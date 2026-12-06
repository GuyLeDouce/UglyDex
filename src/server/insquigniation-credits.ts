import 'server-only';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  quizEntry,
  quizLadder,
  quizMaxAward,
  quizRounds,
  quizTiming,
  type QuizCreditCommand,
  type QuizCreditView,
} from '@/domain/insquigniation-credits';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import type {
  ArcadeMawPilotWallet,
  ArcadeQuizRun,
  Prisma,
} from '@/generated/prisma/client';
import type { ArcadeAccess } from './arcade-bridge';
import { charmAtoms, readArcadeBalances } from './arcade-maw-exchange';
import {
  activeQuizRun,
  boundWallet,
  lockMawWallet,
  MawPilotError,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';
import { db } from './db';
import { assertDeploymentBinding } from './deployment';
import bank from './insquigniation-questions.json';

const stakeUnits = BigInt(quizEntry) * 100n;
const maxAwardUnits = BigInt(quizMaxAward) * 100n;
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
  awards: z.array(z.number().int().nonnegative()).length(quizRounds + 1),
  maxAward: z.number().int().positive(),
  left: z.boolean(),
});

type RunState = z.infer<typeof runState>;
type QuizStore = Pick<
  Prisma.TransactionClient,
  'arcadeQuizRun' | 'arcadeQuizReserve' | 'arcadeMawExchange'
>;

function shuffle<T>(items: readonly T[]) {
  const shuffled = [...items];
  for (let end = shuffled.length - 1; end > 0; end--) {
    const other = randomInt(end + 1);
    [shuffled[end], shuffled[other]] = [shuffled[other], shuffled[end]];
  }
  return shuffled;
}

function newRun(): RunState {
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
    awards: Array.from(
      { length: quizRounds + 1 },
      (_, count) => quizLadder.find((row) => count >= row.correct)?.award ?? 0,
    ),
    maxAward: quizMaxAward,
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

function visibleRun(run: ArcadeQuizRun): NonNullable<QuizCreditView['run']> {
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
    award: Number(run.awardUnits) / 100,
    left: state.left,
  };
}

async function view(
  store: QuizStore,
  wallet: ArcadeMawPilotWallet,
  initial: bigint | null,
) {
  const [reserve, run, exchange] = await Promise.all([
    store.arcadeQuizReserve.findUnique({ where: { ownerId: wallet.ownerId } }),
    store.arcadeQuizRun.findFirst({
      where: { ownerId: wallet.ownerId },
      orderBy: [
        { closedAt: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
    }),
    pendingMawExchange(store, wallet.ownerId),
  ]);
  return {
    serverTime: Date.now(),
    balanceUnits: Number(wallet.units),
    revision: wallet.revision,
    canStart:
      initial !== null &&
      !exchange &&
      wallet.units >= stakeUnits &&
      wallet.backingUnits - stakeUnits + maxAwardUnits <= walletLimitUnits &&
      (!reserve || reserve.initialUnits === initial) &&
      (reserve?.units ?? initial) + stakeUnits >= maxAwardUnits &&
      (reserve?.units ?? initial) + stakeUnits <= walletLimitUnits,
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
  checkedRevision: number | null,
) {
  const { ownerId } = wallet;
  const existing = await tx.arcadeQuizRun.findFirst({
    where: { id: input.id, ownerId },
  });
  if (existing || (await activeQuizRun(tx, ownerId))) return wallet;
  if (
    wallet.revision !== input.revision ||
    wallet.revision >= mawRevisionLimit - 1
  )
    throw new MawPilotError(
      409,
      'The credit balance changed. Reload before starting.',
    );
  if (wallet.units < stakeUnits)
    throw new MawPilotError(409, 'You need 10 Real Credits to start.');
  if (await pendingMawExchange(tx, ownerId))
    throw new MawPilotError(
      409,
      'Wait for your CHARM exchange to finish before starting.',
    );
  let reserve = await tx.arcadeQuizReserve.findUnique({ where: { ownerId } });
  if (!reserve) {
    if (checkedRevision !== wallet.revision)
      throw new MawPilotError(409, 'The quiz reserve must be verified again.');
    reserve = await tx.arcadeQuizReserve.create({
      data: { ownerId, initialUnits: initial, units: initial },
    });
  }
  if (
    reserve.initialUnits !== initial ||
    reserve.units + stakeUnits < maxAwardUnits ||
    reserve.units + stakeUnits > walletLimitUnits ||
    wallet.backingUnits - stakeUnits + maxAwardUnits > walletLimitUnits
  )
    throw new MawPilotError(
      409,
      'The quiz payout reserve cannot cover a new round.',
    );
  await tx.arcadeQuizRun.create({
    data: { id: input.id, ownerId, stakeUnits, state: newRun() },
  });
  await tx.arcadeQuizReserve.update({
    where: { ownerId },
    data: { units: { increment: stakeUnits } },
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

async function playRun(
  tx: Prisma.TransactionClient,
  wallet: ArcadeMawPilotWallet,
  input: Exclude<QuizCreditCommand, { action: 'start' }>,
) {
  const { ownerId } = wallet;
  const run = await tx.arcadeQuizRun.findFirst({
    where: { id: input.id, ownerId },
  });
  if (!run) throw new MawPilotError(404, 'Quiz round not found.');
  if (run.closedAt) return wallet;
  const state = runState.parse(run.state);
  if (input.action !== 'leave' && input.index !== state.index) return wallet;

  if (input.action === 'next') {
    if (state.deadline !== null || state.index >= quizRounds - 1) return wallet;
    state.index++;
    state.deadline = Date.now() + quizTiming * 1000;
    await tx.arcadeQuizRun.update({ where: { id: run.id }, data: { state } });
    return wallet;
  }
  if (input.action === 'answer') {
    if (state.deadline === null) return wallet;
    if (input.option === null && Date.now() <= state.deadline) return wallet;
    if (
      input.option !== null &&
      input.option >= state.questions[state.index].options.length
    )
      throw new MawPilotError(400, 'That answer is unavailable.');
    state.answers.push(Date.now() > state.deadline ? null : input.option);
    state.deadline = null;
    if (state.index < quizRounds - 1) {
      await tx.arcadeQuizRun.update({ where: { id: run.id }, data: { state } });
      return wallet;
    }
  } else {
    state.left = true;
    state.deadline = null;
  }
  const awardUnits =
    BigInt(state.left ? 0 : state.awards[scoreOf(state).correct]) * 100n;
  if (awardUnits > BigInt(state.maxAward) * 100n)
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
  let checkedRevision: number | null = null;
  if (input.action === 'start') {
    if (initial === null)
      throw new MawPilotError(404, 'Real Credits quiz unavailable.');
    if (
      !(await store.arcadeQuizReserve.findUnique({
        where: { ownerId: access.discordId },
      }))
    ) {
      const wallet = await quizWallet(store, access);
      if (!wallet)
        throw new MawPilotError(404, 'Real Credits wallet unavailable.');
      if (wallet.revision !== input.revision || wallet.units < stakeUnits)
        throw new MawPilotError(
          409,
          'Check your Real Credits balance before starting.',
        );
      const balances = await readArcadeBalances(wallet);
      if (
        charmAtoms(balances.treasury) <
        (wallet.backingUnits + initial) * 10n ** 16n
      )
        throw new MawPilotError(
          409,
          'The treasury balance cannot cover the separate quiz reserve.',
        );
      checkedRevision = wallet.revision;
    }
    return store.$transaction(async (tx) => {
      await lockMawWallet(tx, access.discordId);
      const wallet = await quizWallet(tx, access);
      if (!wallet)
        throw new MawPilotError(404, 'Real Credits wallet unavailable.');
      return view(
        tx,
        await startRun(tx, wallet, input, initial, checkedRevision),
        initial,
      );
    });
  }

  return store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const wallet = await quizWallet(tx, access);
    if (!wallet)
      throw new MawPilotError(404, 'Real Credits wallet unavailable.');
    return view(tx, await playRun(tx, wallet, input), initial);
  });
}
