import 'server-only';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  quizEntry,
  quizBets,
  quizPayout,
  quizMaxAward,
  quizRounds,
  quizTiming,
  type QuizBet,
  type QuizCreditCommand,
  type QuizCreditView,
} from '@/domain/insquigniation-credits';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import type {
  ArcadeMawPilotWallet,
  ArcadeQuizRun,
  Prisma,
} from '@/generated/prisma/client';
import { arcadePracticeOwner, type ArcadeAccess } from './arcade-bridge';
import {
  arcadeTreasuryTopUpEnabled,
  readTreasuryBacking,
  TreasuryBalanceRequired,
} from './arcade-treasury';
import {
  activeHigherRound,
  activeMinefieldRound,
  activeQuizRun,
  boundWallet,
  lockMawWallet,
  MawPilotError,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';
import { db } from './db';
import { gameWallet, moveGameWallet } from './arcade-game-wallet';
import {
  activePracticeQuiz,
  hasPracticeBonus,
  lockPracticeWallet,
  persistentPracticeEnabled,
  refillPracticeWallet,
} from './arcade-practice-bank';
import {
  creditUnits as practiceUnits,
  practiceMaxRevision,
  practiceMaxUnits,
} from '@/domain/arcade-practice-ledger';
import { assertDeploymentBinding } from './deployment';
import bank from './insquigniation-questions.json';

const creditUnits = (credits: number) => BigInt(credits * 100);
const maxUnits = (bet: QuizBet) => creditUnits(quizPayout(bet, quizRounds));
const walletLimitUnits = 10_000_000_000n;
const tierOrder = [1, 1, 2, 2, 3, 3, 4, 5];

const roundQuestion = z.object({
  prompt: z.string().min(1),
  options: z.array(z.string().min(1)).min(2).max(4),
  category: z.string().min(1),
  correct: z.number().int().min(0).max(3),
});
const runState = z.object({
  questions: z.array(roundQuestion).length(quizRounds),
  answers: z.array(z.number().int().min(0).max(3).nullable()).max(quizRounds),
  index: z
    .number()
    .int()
    .min(0)
    .max(quizRounds - 1),
  deadline: z.number().int().positive().nullable(),
  awards: z.array(z.number().nonnegative()).length(quizRounds + 1),
  maxAward: z.number().positive(),
  left: z.boolean(),
});

type RunState = z.infer<typeof runState>;
type QuizStore = Pick<
  Prisma.TransactionClient,
  | 'arcadeQuizRun'
  | 'arcadeQuizReserve'
  | 'arcadeMawExchange'
  | 'arcadeMinefieldRound'
  | 'arcadeHigherRound'
>;

function shuffle<T>(items: readonly T[]) {
  const shuffled = [...items];
  for (let end = shuffled.length - 1; end > 0; end--) {
    const other = randomInt(end + 1);
    [shuffled[end], shuffled[other]] = [shuffled[other], shuffled[end]];
  }
  return shuffled;
}

function newRun(bet: QuizBet): RunState {
  const choices = [1, 2, 3, 4, 5].map((tier) =>
    shuffle(bank.filter((question) => question.tier === tier)),
  );
  const questions = tierOrder.map((tier) => {
    const question = choices[tier - 1].pop();
    if (
      !question ||
      question.correct < 0 ||
      question.correct >= question.options.length
    )
      throw new Error('The quiz question bank is incomplete.');
    const options = shuffle(question.options.map((_, index) => index));
    return {
      prompt: question.prompt,
      category: question.category,
      options: options.map((index) => question.options[index]),
      correct: options.indexOf(question.correct),
    };
  });
  return {
    questions,
    answers: [],
    index: 0,
    deadline: Date.now() + quizTiming * 1000,
    left: false,
    awards: Array.from({ length: quizRounds + 1 }, (_, count) =>
      quizPayout(bet, count),
    ),
    maxAward: quizPayout(bet, quizRounds),
  };
}

export function quizCreditsReserve() {
  const amount = process.env.ARCADE_QUIZ_RESERVE_CHARM ?? '';
  if (
    process.env.ARCADE_QUIZ_REAL_CREDITS_ENABLED !== '1' ||
    !/^\d{1,8}$/.test(amount) ||
    Number(amount) < quizMaxAward - quizEntry ||
    Number(amount) > 99_999_990
  )
    return null;
  return BigInt(amount) * 100n;
}

async function quizWallet(
  store: Prisma.TransactionClient,
  access: ArcadeAccess,
) {
  const config = pilotConfig();
  if (!config) return null;
  return boundWallet(store, access, config);
}

function scoreOf(state: RunState) {
  let correct = 0;
  let streak = 0;
  for (const [index, answer] of state.answers.entries()) {
    if (answer === state.questions[index].correct) {
      correct++;
      streak++;
    } else {
      streak = 0;
    }
  }
  return { correct, streak };
}

function visibleRun(
  run: Omit<ArcadeQuizRun, 'ownerId' | 'createdAt'>,
  scale = 100,
): NonNullable<QuizCreditView['run']> {
  const state = runState.parse(run.state);
  const question = state.questions[state.index];
  const selected = state.answers[state.index];
  const answered = state.index < state.answers.length;
  return {
    id: run.id,
    index: state.index,
    ...scoreOf(state),
    phase: run.closedAt ? 'result' : answered ? 'feedback' : 'question',
    question: run.closedAt
      ? null
      : {
          prompt: question.prompt,
          options: question.options,
          category: question.category,
        },
    deadline: state.deadline,
    feedback: answered
      ? {
          correct: selected === question.correct,
          correctOption: question.correct,
          selected,
        }
      : null,
    bet: z.literal(quizBets).parse(Number(run.stakeUnits) / scale),
    award: Number(run.awardUnits) / scale,
    left: state.left,
  };
}

async function view(
  store: QuizStore,
  wallet: ArcadeMawPilotWallet,
  initial: bigint | null,
) {
  const [reserve, run, exchange, minefield, higher] = await Promise.all([
    store.arcadeQuizReserve.findUnique({ where: { ownerId: wallet.ownerId } }),
    store.arcadeQuizRun.findFirst({
      where: { ownerId: wallet.ownerId },
      orderBy: [
        { closedAt: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
    }),
    pendingMawExchange(store, wallet.ownerId),
    activeMinefieldRound(store, wallet.ownerId),
    activeHigherRound(store, wallet.ownerId),
  ]);
  const pool = reserve?.units ?? initial;
  const availableBets =
    pool !== null &&
    initial !== null &&
    !exchange &&
    !minefield &&
    !higher &&
    (!reserve || reserve.initialUnits === initial) &&
    wallet.revision < mawRevisionLimit - 1
      ? quizBets.filter((bet) => {
          const stake = creditUnits(bet);
          const maximum = maxUnits(bet);
          return (
            wallet.units >= stake &&
            wallet.backingUnits - stake + maximum <= walletLimitUnits &&
            pool + stake <= walletLimitUnits &&
            (pool + stake >= maximum || arcadeTreasuryTopUpEnabled())
          );
        })
      : [];
  return {
    serverTime: Date.now(),
    balanceUnits: Number(wallet.units),
    revision: wallet.revision,
    canStart: availableBets.includes(quizEntry),
    availableBets,
    run: run ? visibleRun(run) : null,
  };
}

export async function quizCreditsView(
  access: ArcadeAccess,
): Promise<QuizCreditView | null> {
  const initial = quizCreditsReserve();
  const store = db();
  if (initial === null && !(await activeQuizRun(store, access.discordId)))
    return null;
  const wallet = await quizWallet(store, access);
  return wallet ? view(store, wallet, initial) : null;
}

async function startRun(
  tx: Prisma.TransactionClient,
  wallet: ArcadeMawPilotWallet,
  input: Extract<QuizCreditCommand, { action: 'start' }>,
  initial: bigint,
  treasuryAtoms: bigint | undefined,
) {
  const { ownerId } = wallet;
  const existing = await tx.arcadeQuizRun.findFirst({
    where: { id: input.id, ownerId },
  });
  const bet = input.bet;
  const stakeUnits = creditUnits(bet);
  const maxAwardUnits = maxUnits(bet);
  if (existing) {
    if (existing.stakeUnits !== stakeUnits)
      throw new MawPilotError(409, 'This entry already used a different bet.');
    return wallet;
  }
  if (await activeQuizRun(tx, ownerId)) return wallet;
  if (await activeMinefieldRound(tx, ownerId))
    throw new MawPilotError(409, 'Finish your Squig Portal Hunt round first.');
  if (await activeHigherRound(tx, ownerId))
    throw new MawPilotError(409, 'Finish your Higher or Uglier round first.');
  if (
    wallet.revision !== input.revision ||
    wallet.revision >= mawRevisionLimit - 1
  )
    throw new MawPilotError(
      409,
      'The credit balance changed. Reload before starting.',
    );
  if (wallet.units < stakeUnits)
    throw new MawPilotError(409, 'You need ' + bet + ' Real Credits to start.');
  if (await pendingMawExchange(tx, ownerId))
    throw new MawPilotError(
      409,
      'Wait for your CHARM exchange to finish before starting.',
    );
  const reserve = await tx.arcadeQuizReserve.findUnique({ where: { ownerId } });
  const pool = reserve?.units ?? initial;
  const required = maxAwardUnits - stakeUnits;
  const extra = pool >= required ? 0n : required - pool;
  if (
    (reserve && reserve.initialUnits !== initial) ||
    (extra && !arcadeTreasuryTopUpEnabled()) ||
    pool + extra + stakeUnits > walletLimitUnits ||
    wallet.backingUnits - stakeUnits + maxAwardUnits > walletLimitUnits
  )
    throw new MawPilotError(
      409,
      'The quiz payout reserve cannot cover this bet.',
    );
  if (!reserve || extra) {
    if (treasuryAtoms === undefined)
      throw new TreasuryBalanceRequired(wallet, extra > 0n);
    if (treasuryAtoms < (wallet.backingUnits + pool + extra) * 10n ** 16n)
      throw new MawPilotError(
        409,
        'The treasury balance cannot cover the separate quiz reserve.',
      );
  }
  await tx.arcadeQuizReserve.upsert({
    where: { ownerId },
    create: {
      ownerId,
      initialUnits: initial,
      units: initial + extra + stakeUnits,
    },
    update: { units: { increment: extra + stakeUnits } },
  });
  await tx.arcadeQuizRun.create({
    data: { id: input.id, ownerId, stakeUnits, state: newRun(bet) },
  });
  return tx.arcadeMawPilotWallet.update({
    where: { ownerId },
    data: {
      units: { decrement: stakeUnits },
      backingUnits: { decrement: stakeUnits },
      revision: { increment: 1 },
    },
  });
}

type QuizMove = Exclude<QuizCreditCommand, { action: 'start' }>;
function advanceQuiz(run: Pick<ArcadeQuizRun, 'state'>, input: QuizMove) {
  const state = runState.parse(run.state);
  if (input.action !== 'leave' && input.index !== state.index) return null;

  if (input.action === 'next') {
    if (state.deadline !== null || state.index >= quizRounds - 1) return null;
    state.index++;
    state.deadline = Date.now() + quizTiming * 1000;
    return { state, closed: false };
  }
  if (input.action === 'answer') {
    if (state.deadline === null) return null;
    if (input.option === null && Date.now() <= state.deadline) return null;
    if (
      input.option !== null &&
      input.option >= state.questions[state.index].options.length
    )
      throw new MawPilotError(400, 'That answer is unavailable.');
    state.answers.push(Date.now() > state.deadline ? null : input.option);
    state.deadline = null;
    if (state.index < quizRounds - 1) {
      return { state, closed: false };
    }
  } else {
    state.left = true;
    state.deadline = null;
  }
  return { state, closed: true };
}

async function playRun(
  tx: Prisma.TransactionClient,
  wallet: ArcadeMawPilotWallet,
  input: QuizMove,
) {
  const { ownerId } = wallet;
  const run = await tx.arcadeQuizRun.findFirst({
    where: { id: input.id, ownerId },
  });
  if (!run) throw new MawPilotError(404, 'Quiz round not found.');
  if (run.closedAt) return wallet;
  const next = advanceQuiz(run, input);
  if (!next) return wallet;
  const { state } = next;
  if (!next.closed) {
    await tx.arcadeQuizRun.update({ where: { id: run.id }, data: { state } });
    return wallet;
  }
  const awardUnits = creditUnits(
    state.left ? 0 : state.awards[scoreOf(state).correct],
  );
  if (awardUnits > creditUnits(state.maxAward))
    throw new Error('Quiz award exceeds the stored maximum.');
  if (awardUnits) {
    if (await pendingMawExchange(tx, ownerId))
      throw new MawPilotError(
        409,
        'Wait for your CHARM exchange to finish before settling the quiz.',
      );
    const reserve = await tx.arcadeQuizReserve.findUniqueOrThrow({
      where: { ownerId },
    });
    if (
      reserve.units < awardUnits ||
      wallet.backingUnits + awardUnits > walletLimitUnits ||
      wallet.revision >= mawRevisionLimit
    )
      throw new MawPilotError(
        409,
        'Quiz payout is temporarily unavailable. The round is saved.',
      );
    await tx.arcadeQuizReserve.update({
      where: { ownerId },
      data: { units: { decrement: awardUnits } },
    });
  }
  await tx.arcadeQuizRun.update({
    where: { id: run.id },
    data: { state, awardUnits, closedAt: new Date() },
  });
  return awardUnits
    ? tx.arcadeMawPilotWallet.update({
        where: { ownerId },
        data: {
          units: { increment: awardUnits },
          backingUnits: { increment: awardUnits },
          revision: { increment: 1 },
        },
      })
    : wallet;
}

export async function applyQuizCredits(
  access: ArcadeAccess,
  input: QuizCreditCommand,
) {
  const initial = quizCreditsReserve();
  await assertDeploymentBinding();
  const store = db();
  if (input.action === 'start') {
    if (initial === null)
      throw new MawPilotError(404, 'Real Credits quiz unavailable.');
    const enter = (treasuryAtoms?: bigint) =>
      store.$transaction(async (tx) => {
        await lockMawWallet(tx, access.discordId);
        const wallet = await quizWallet(tx, access);
        if (!wallet)
          throw new MawPilotError(404, 'Real Credits wallet unavailable.');
        return view(
          tx,
          await startRun(tx, wallet, input, initial, treasuryAtoms),
          initial,
        );
      });
    try {
      return await enter();
    } catch (error) {
      if (!(error instanceof TreasuryBalanceRequired)) throw error;
      return enter(await readTreasuryBacking(error));
    }
  }

  return store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const wallet = await quizWallet(tx, access);
    if (!wallet)
      throw new MawPilotError(404, 'Real Credits wallet unavailable.');
    return view(tx, await playRun(tx, wallet, input), initial);
  });
}

async function practiceObstruction(
  tx: Prisma.TransactionClient,
  ownerId: string,
) {
  return (await activeMinefieldRound(tx, ownerId, true))
    ? 'Finish your Practice Portal Hunt first.'
    : (await activeHigherRound(tx, ownerId, true))
      ? 'Finish your Practice Higher or Uglier round first.'
      : (await hasPracticeBonus(tx, ownerId))
        ? 'Finish the current Maw Practice bonus first.'
        : null;
}

async function practiceView(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
): Promise<QuizCreditView | null> {
  const wallet = await gameWallet(tx, access, true);
  if (!wallet) return null;
  const run = await tx.arcadePracticeQuizRun.findFirst({
    where: { ownerId: arcadePracticeOwner(access) },
    orderBy: [
      { closedAt: { sort: 'desc', nulls: 'first' } },
      { createdAt: 'desc' },
    ],
  });
  const availableBets =
    persistentPracticeEnabled() &&
    wallet.revision < practiceMaxRevision - 1 &&
    !(await practiceObstruction(tx, arcadePracticeOwner(access)))
      ? quizBets.filter(
          (bet) =>
            wallet.units >= practiceUnits(bet) &&
            wallet.units -
              practiceUnits(bet) +
              practiceUnits(quizPayout(bet, quizRounds)) <=
              BigInt(practiceMaxUnits),
        )
      : [];
  return {
    serverTime: Date.now(),
    balanceUnits: Number(wallet.units) * 12.5,
    revision: wallet.revision,
    canStart: availableBets.includes(quizEntry),
    availableBets,
    run: run ? visibleRun(run, 8) : null,
  };
}

export function quizPracticeView(access: ArcadeAccess) {
  return db().$transaction((tx) => practiceView(tx, access), {
    isolationLevel: 'RepeatableRead',
  });
}

export async function applyQuizPractice(
  access: ArcadeAccess,
  input: QuizCreditCommand,
) {
  const ownerId = arcadePracticeOwner(access);
  return db().$transaction(async (tx) => {
    await lockPracticeWallet(tx, ownerId);
    const wallet = await gameWallet(tx, access, true);
    if (!wallet)
      throw new MawPilotError(409, 'Reload Practice to open the wallet.');
    const run = await tx.arcadePracticeQuizRun.findFirst({
      where: { id: input.id, ownerId },
    });
    if (input.action === 'start') {
      if (run) {
        if (run.stakeUnits !== practiceUnits(input.bet))
          throw new MawPilotError(
            409,
            'This entry already used a different bet.',
          );
        return practiceView(tx, access);
      }
      if (await activePracticeQuiz(tx, ownerId))
        return practiceView(tx, access);
      if (!persistentPracticeEnabled())
        throw new MawPilotError(409, 'Practice is paused.');
      const blocked = await practiceObstruction(tx, ownerId);
      if (blocked) throw new MawPilotError(409, blocked);
      if (
        wallet.revision !== input.revision ||
        wallet.revision >= practiceMaxRevision - 1
      )
        throw new MawPilotError(
          409,
          'The Practice balance changed. Check the wallet before starting.',
        );
      const stake = practiceUnits(input.bet);
      if (
        wallet.units < stake ||
        wallet.units -
          stake +
          practiceUnits(quizPayout(input.bet, quizRounds)) >
          BigInt(practiceMaxUnits)
      )
        throw new MawPilotError(
          409,
          'The Practice wallet cannot cover this entry.',
        );
      await tx.arcadePracticeQuizRun.create({
        data: {
          id: input.id,
          ownerId,
          stakeUnits: stake,
          state: newRun(input.bet),
        },
      });
      await moveGameWallet(
        tx,
        ownerId,
        wallet,
        true,
        stake,
        0n,
        input.id,
        'quiz',
      );
      return practiceView(tx, access);
    }
    if (!run) throw new MawPilotError(404, 'Quiz round not found.');
    if (run.closedAt) return practiceView(tx, access);
    const next = advanceQuiz(run, input);
    if (!next) return practiceView(tx, access);
    const { state } = next;
    const awardUnits = practiceUnits(
      next.closed && !state.left ? state.awards[scoreOf(state).correct] : 0,
    );
    if (awardUnits > practiceUnits(state.maxAward))
      throw new Error('Quiz award exceeds the stored maximum.');
    await tx.arcadePracticeQuizRun.update({
      where: { id: run.id },
      data: {
        state,
        awardUnits,
        closedAt: next.closed ? new Date() : null,
      },
    });
    if (awardUnits)
      await moveGameWallet(
        tx,
        ownerId,
        wallet,
        true,
        0n,
        awardUnits,
        run.id,
        'quiz',
      );
    if (next.closed) await refillPracticeWallet(tx, ownerId);
    return practiceView(tx, access);
  });
}
