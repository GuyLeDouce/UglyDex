import 'server-only';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import snapshot from '../../data/squigs.json';
import type { ArcadeHigherRound, Prisma } from '@/generated/prisma/client';
import {
  defaultHigherSettings,
  higherCard,
  higherDeck,
  higherDirections,
  higherDraw,
  higherOffer,
  higherProof,
  higherSettings,
  higherState,
  higherStatuses,
  initialHigherFactor,
  type HigherCommand,
  type HigherDeck,
  type HigherMode,
  type HigherRoundView,
  type HigherSettings,
  type HigherState,
  type HigherView,
} from '@/domain/arcade-higher';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import {
  practiceMaxRevision,
  practiceMaxUnits,
} from '@/domain/arcade-practice-ledger';
import {
  arcadeCanUseRealCredits,
  arcadePracticeOwner,
  holderReserveLimit,
  type ArcadeAccess,
} from './arcade-bridge';
import {
  activeHigherRound,
  activeMinefieldRound,
  activeQuizRun,
  lockMawWallet,
  pendingMawExchange,
} from './arcade-maw-pilot';
import {
  gameWallet,
  moveGameWallet,
  type GameWallet,
} from './arcade-game-wallet';
import {
  lockPracticeWallet,
  persistentPracticeEnabled,
} from './arcade-practice-ledger';
import {
  arcadeTreasuryTopUpEnabled,
  assertArcadeCoverage,
  MawPilotError,
  readTreasuryBacking,
  TreasuryBalanceRequired,
} from './arcade-treasury';
import { db } from './db';
import {
  activePracticeQuiz,
  hasPracticeBonus,
  refillPracticeWallet,
} from './arcade-practice-bank';
import { assertDeploymentBinding } from './deployment';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const key = 'game';
const scale = (practice: boolean) => (practice ? 8 : 100);
const ledgerUnits = (units: bigint, practice: boolean) =>
  Number(units) / scale(practice);
const realLimit = 10_000_000_000n;
const cardsSchema = z.array(higherCard).min(3);
function canonicalCard(record: (typeof snapshot.records)[number]) {
  if (record.fileName !== record.tokenId + '.png') return [];
  const { Type: species, ...traits } = record.traits;
  const parsed = higherCard.safeParse({
    tokenId: record.tokenId,
    name: record.name,
    points: record.uglyPoints,
    rarity: record.rarityTier,
    species: species || null,
    og: record.og,
    legendary: record.legendary,
    traits,
  });
  return parsed.success &&
    parsed.data.legendary === (parsed.data.rarity === 'legendary')
    ? [parsed.data]
    : [];
}
const catalog = higherDeck(snapshot.records.flatMap(canonicalCard));
// A small rotating sample of public specimens keeps guest downloads light.
export function guestCards() {
  const cards = catalog.sorted;
  const step = Math.max(1, Math.floor(cards.length / 180));
  const offset = randomInt(step);
  return cards.filter((_, i) => i % step === offset);
}
function deckDigest(cards: HigherDeck['sorted']) {
  return sha(
    JSON.stringify(
      cards.map((item) => ({
        ...item,
        traits: Object.fromEntries(
          Object.entries(item.traits).sort(([a], [b]) =>
            a.localeCompare(b, 'en'),
          ),
        ),
      })),
    ),
  );
}
const version = deckDigest(catalog.sorted);

export function higherCatalogSummary() {
  return {
    version,
    source: snapshot.sourceRevision,
    count: catalog.sorted.length,
    excluded: snapshot.records.length - catalog.sorted.length,
    distribution: [...catalog.groups.entries()].map(
      ([points, { lower, higher }]) => ({
        points,
        count: catalog.sorted.length - lower - higher,
        lower,
        higher,
      }),
    ),
  };
}

type Store = Prisma.TransactionClient;
type Start = Extract<HigherCommand, { action: 'start' }>;
type Move = Exclude<HigherCommand, Start>;
type Terms = Pick<
  ArcadeHigherRound,
  'id' | 'entryUnits' | 'maxAwardUnits' | 'deckId'
>;

export async function readHigherSettings(
  store: Pick<Store, 'arcadeHigherSettings'> = db(),
) {
  const record = await store.arcadeHigherSettings.findUnique({
    where: { key },
  });
  return record ? higherSettings.parse(record.settings) : defaultHigherSettings;
}

export async function saveHigherSettings(
  access: ArcadeAccess,
  settings: HigherSettings,
) {
  await db().$transaction(async (tx) => {
    await tx.arcadeHigherSettings.upsert({
      where: { key },
      create: { key, settings },
      update: { settings },
    });
    await tx.operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        action: 'ARCADE_HIGHER_SETTINGS',
        subject: 'higher-or-uglier',
        detail: settings,
      },
    });
  });
}

function card(deck: HigherDeck, id: number) {
  const found = deck.byId.get(id);
  if (!found)
    throw new Error('Higher or Uglier card is unavailable in its saved deck.');
  return found;
}

function candidateOffers(row: Terms, state: HigherState, deck: HigherDeck) {
  const { lower, higher } = deck.groups.get(card(deck, state.current).points)!;
  const total = lower + higher;
  if (!lower || !higher) return [];
  return higherDirections.map((direction) => {
    const eligible = direction === 'higher' ? higher : lower;
    const offer = higherOffer(state.factor, row.entryUnits, eligible, total);
    return {
      direction,
      eligible,
      total,
      offer,
      allowed: offer.award <= row.maxAwardUnits,
    };
  });
}

function commitDraw(row: Terms, state: HigherState, deck: HigherDeck) {
  const { lower, higher } = deck.groups.get(card(deck, state.current).points)!;
  const id = higherDraw(deck, lower, higher, randomInt(lower + higher)).tokenId;
  const nonce = randomBytes(32).toString('hex');
  return {
    id,
    nonce,
    hash: sha(
      higherProof(
        row.id,
        row.deckId,
        state.history.length,
        state.current,
        id,
        nonce,
      ),
    ),
  };
}

function grossUnits(row: ArcadeHigherRound, state: HigherState) {
  if (row.status !== 'ACTIVE') return row.awardUnits;
  return row.correct
    ? (row.entryUnits * BigInt(state.factor.numerator)) /
        BigInt(state.factor.denominator)
    : 0n;
}

function visible(row: ArcadeHigherRound, deck: HigherDeck): HigherRoundView {
  const state = higherState.parse(row.state);
  return {
    id: row.id,
    deck: row.deckId,
    status: higherStatuses.parse(row.status),
    entry: ledgerUnits(row.entryUnits, row.practice),
    targetBps: state.targetBps,
    limit: state.limit,
    correct: row.correct,
    step: row.attempts,
    gross: ledgerUnits(grossUnits(row, state), row.practice),
    award: ledgerUnits(row.awardUnits, row.practice),
    initial: card(deck, state.initial),
    current: card(deck, state.current),
    commitment: state.pending?.hash ?? null,
    options:
      row.status === 'ACTIVE'
        ? candidateOffers(row, state, deck).map((choice) => ({
            direction: choice.direction,
            probability: choice.eligible / choice.total,
            gross: choice.allowed
              ? ledgerUnits(choice.offer.award, row.practice)
              : null,
            multiplier: choice.allowed
              ? Number(choice.offer.award) / Number(row.entryUnits)
              : null,
          }))
        : [],
    history: state.history.map((move) => ({
      ...move,
      previous: card(deck, move.from),
      revealed: card(deck, move.to),
    })),
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadDeck(tx: Store, id: string) {
  if (id === version) return catalog;
  const saved = await tx.arcadeHigherDeck.findUniqueOrThrow({ where: { id } });
  const cards = cardsSchema.parse(saved.cards);
  if (deckDigest(cards) !== id)
    throw new Error('Higher or Uglier deck version mismatch.');
  return higherDeck(cards);
}

async function conflict(tx: Store, ownerId: string, practice: boolean) {
  if (practice && (await activePracticeQuiz(tx, ownerId)))
    return 'Finish InSquigniation Practice first.';
  if (practice && (await hasPracticeBonus(tx, ownerId)))
    return 'Finish the current Maw Practice bonus first.';
  if (await activeMinefieldRound(tx, ownerId, practice))
    return 'Finish Squig Portal Hunt first.';
  if (!practice && (await activeQuizRun(tx, ownerId)))
    return 'Finish InSquigniation first.';
  if (!practice && (await pendingMawExchange(tx, ownerId)))
    return 'Resolve the pending Credit exchange first.';
  return null;
}

export async function higherViewTx(
  tx: Store,
  access: ArcadeAccess,
  mode: HigherMode,
  selected?: ArcadeHigherRound,
): Promise<HigherView> {
  const practice = mode === 'practice';
  const ownerId = practice ? arcadePracticeOwner(access) : access.discordId;
  const where = { ownerId, practice };
  const [settings, wallet] = await Promise.all([
    readHigherSettings(tx),
    gameWallet(tx, access, practice),
  ]);
  if (!wallet)
    return {
      settings,
      balance: 0,
      revision: 0,
      blocked: 'Open the Arcade Wallet to fund this mode.',
      round: null,
      history: [],
      archive: {
        count: 0,
        total: catalog.sorted.length,
        covered: 0,
        legendary: 0,
        species: [],
        rarities: [],
        cards: [],
      },
      stats: {
        rounds: 0,
        attempts: 0,
        correct: 0,
        streak: 0,
        multiplier: 0,
        entered: 0,
        paid: 0,
      },
    };
  const [other, active, rows, totals, encounters] = await Promise.all([
    conflict(tx, ownerId, practice),
    activeHigherRound(tx, ownerId, practice),
    tx.arcadeHigherRound.findMany({
      where: { ...where, closedAt: { not: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 12,
    }),
    tx.$queryRaw<
      Array<{
        rounds: bigint;
        attempts: bigint;
        correct: bigint;
        streak: number;
        multiplier: number;
        entered: bigint;
        paid: bigint;
      }>
    >`
      SELECT count(*) AS rounds, coalesce(sum(attempts),0)::bigint AS attempts,
        coalesce(sum(correct),0)::bigint AS correct, coalesce(max(correct),0) AS streak,
        coalesce(max("awardUnits"::float8 / "entryUnits"),0) AS multiplier,
        coalesce(sum("entryUnits"),0)::bigint AS entered, coalesce(sum("awardUnits"),0)::bigint AS paid
      FROM "ArcadeHigherRound" WHERE "ownerId" = ${ownerId} AND practice = ${practice} AND "closedAt" IS NOT NULL`,
    tx.$queryRaw<Array<{ token: number; deck: string }>>`
      SELECT DISTINCT ON (token) token, "deckId" AS deck
        FROM "ArcadeHigherRound" CROSS JOIN LATERAL unnest(encountered) AS tokens(token)
        WHERE "ownerId" = ${ownerId} AND practice = ${practice}
        ORDER BY token, "createdAt" DESC, id DESC`,
  ]);
  const deckReads = new Map<string, Promise<HigherDeck>>();
  function getDeck(id: string) {
    const loaded = deckReads.get(id) ?? loadDeck(tx, id);
    deckReads.set(id, loaded);
    return loaded;
  }
  const latest = active ?? selected ?? rows[0];
  const display = async (row: ArcadeHigherRound) =>
    visible(row, await getDeck(row.deckId));
  const [round, history, discovered] = await Promise.all([
    latest ? display(latest) : Promise.resolve(null),
    Promise.all(rows.map(display)),
    Promise.all(
      encounters.map(async (row) => card(await getDeck(row.deck), row.token)),
    ),
  ]);
  const [stats] = totals;
  const covered = discovered.filter((item) =>
    catalog.byId.has(item.tokenId),
  ).length;
  return {
    settings,
    balance: ledgerUnits(wallet.units, practice),
    revision: wallet.revision,
    blocked:
      other ??
      (!settings.enabled ||
      !(practice
        ? settings.practice && persistentPracticeEnabled()
        : settings.real)
        ? 'New rounds are paused in this mode.'
        : null),
    round,
    history,
    archive: {
      count: discovered.length,
      total: catalog.sorted.length,
      covered,
      legendary: discovered.filter((item) => item.legendary).length,
      species: [
        ...new Set(
          discovered.flatMap((item) => (item.species ? [item.species] : [])),
        ),
      ].sort(),
      rarities: [...new Set(discovered.map((item) => item.rarity))].sort(),
      cards: discovered.map(({ tokenId, rarity, points, species }) => ({
        tokenId,
        rarity,
        points,
        species,
      })),
    },
    stats: {
      rounds: Number(stats.rounds),
      attempts: Number(stats.attempts),
      correct: Number(stats.correct),
      streak: stats.streak,
      multiplier: stats.multiplier,
      entered: ledgerUnits(stats.entered, practice),
      paid: ledgerUnits(stats.paid, practice),
    },
  };
}

export function higherView(access: ArcadeAccess, mode: HigherMode) {
  return db().$transaction((tx) => higherViewTx(tx, access, mode), {
    isolationLevel: 'RepeatableRead',
  });
}

async function enter(
  tx: Store,
  access: ArcadeAccess,
  input: Start,
  wallet: GameWallet,
  treasury?: bigint,
) {
  const practice = input.mode === 'practice';
  const ownerId = practice ? arcadePracticeOwner(access) : access.discordId;
  const entryUnits = BigInt(input.entry * scale(practice));
  const existing = await tx.arcadeHigherRound.findFirst({
    where: { id: input.id, ownerId },
  });
  if (existing) {
    if (existing.practice !== practice || existing.entryUnits !== entryUnits)
      throw new MawPilotError(409, 'This entry ID is already in use.');
    return existing;
  }
  const active = await activeHigherRound(tx, ownerId, practice);
  if (active) return active;
  const settings = await readHigherSettings(tx);
  if (
    !settings.enabled ||
    !(practice
      ? settings.practice && persistentPracticeEnabled()
      : settings.real)
  )
    throw new MawPilotError(409, 'New rounds are paused in this mode.');
  if (
    !settings.entries.includes(input.entry) ||
    input.entry > settings.entryLimit
  )
    throw new MawPilotError(409, 'Choose an available entry.');
  if (
    input.revision !== wallet.revision ||
    wallet.revision >= (practice ? practiceMaxRevision : mawRevisionLimit) - 1
  )
    throw new MawPilotError(
      409,
      'Your wallet changed. Reload to check your balance.',
    );
  if (wallet.units < entryUnits)
    throw new MawPilotError(409, 'Insufficient Credits.');
  const obstacle = await conflict(tx, ownerId, practice);
  if (obstacle) throw new MawPilotError(409, obstacle);

  const maxAwardUnits = BigInt(settings.payoutLimit * scale(practice));
  const required = wallet.units - entryUnits + maxAwardUnits;
  if (required > (practice ? BigInt(practiceMaxUnits) : realLimit))
    throw new MawPilotError(
      409,
      'This payout limit exceeds the remaining wallet capacity.',
    );
  let backing = wallet.real?.backingUnits;
  if (wallet.real && backing !== undefined && required > backing) {
    if (!arcadeTreasuryTopUpEnabled())
      throw new MawPilotError(
        409,
        'The reserve cannot cover the configured payout limit.',
      );
    if (treasury === undefined)
      throw new TreasuryBalanceRequired(wallet.real, false);
    await assertArcadeCoverage(
      tx,
      wallet.real,
      required - backing,
      treasury,
      holderReserveLimit(),
    );
    backing = required;
  }
  const terms = { id: input.id, entryUnits, maxAwardUnits, deckId: version };
  const factor = initialHigherFactor(settings.targetBps);
  const initial = catalog.sorted.filter((item) => {
    const { higher, lower } = catalog.groups.get(item.points)!;
    return (
      higher > 0 &&
      lower > 0 &&
      higherOffer(factor, entryUnits, Math.max(higher, lower), higher + lower)
        .award <= maxAwardUnits
    );
  });
  if (!initial.length)
    throw new MawPilotError(
      409,
      'No opening card fits this entry and payout limit.',
    );
  const current = initial[randomInt(initial.length)].tokenId;
  const state: HigherState = {
    initial: current,
    current,
    factor,
    targetBps: settings.targetBps,
    limit: settings.predictions,
    pending: null,
    history: [],
  };
  state.pending = commitDraw(terms, state, catalog);
  await tx.arcadeHigherDeck.createMany({
    data: { id: version, cards: catalog.sorted },
    skipDuplicates: true,
  });
  const row = await tx.arcadeHigherRound.create({
    data: {
      ...terms,
      ownerId,
      practice,
      status: 'ACTIVE',
      state,
      encountered: [current],
    },
  });
  await moveGameWallet(
    tx,
    ownerId,
    wallet,
    practice,
    entryUnits,
    0n,
    row.id,
    'higher',
    backing,
  );
  return row;
}

async function advance(
  tx: Store,
  wallet: GameWallet,
  row: ArcadeHigherRound,
  input: Move,
) {
  if (row.closedAt || row.attempts !== input.step) return row;
  const state = higherState.parse(row.state);
  let correct = row.correct;
  let status: HigherRoundView['status'] = 'ACTIVE';
  let awardUnits = 0n;
  const encountered = [...row.encountered];
  if (input.action === 'predict') {
    const deck = await loadDeck(tx, row.deckId);
    const choice = candidateOffers(row, state, deck).find(
      (option) => option.direction === input.direction,
    );
    const pending = state.pending;
    if (!choice?.allowed || !pending)
      throw new MawPilotError(409, 'That prediction is unavailable.');
    const previous = card(deck, state.current);
    const next = card(deck, pending.id);
    if (
      pending.hash !==
        sha(
          higherProof(
            row.id,
            row.deckId,
            row.attempts,
            state.current,
            next.tokenId,
            pending.nonce,
          ),
        ) ||
      previous.points === next.points
    )
      throw new Error('Invalid committed card.');
    const won =
      input.direction === 'higher'
        ? next.points > previous.points
        : next.points < previous.points;
    state.history.push({
      from: previous.tokenId,
      to: next.tokenId,
      nonce: pending.nonce,
      hash: pending.hash,
      chosen: input.direction,
      correct: won,
      eligible: choice.eligible,
      total: choice.total,
      potentialUnits: String(choice.offer.award),
    });
    encountered.push(next.tokenId);
    state.pending = null;
    if (won) {
      correct++;
      state.factor = {
        numerator: choice.offer.numerator,
        denominator: choice.offer.denominator,
      };
      state.current = next.tokenId;
      if (
        correct >= state.limit ||
        !candidateOffers(row, state, deck).some((option) => option.allowed)
      ) {
        status = 'LIMIT';
        awardUnits = choice.offer.award;
      } else {
        state.pending = commitDraw(row, state, deck);
      }
    } else status = 'LOST';
  } else if (input.action === 'collect') {
    if (!correct)
      throw new MawPilotError(409, 'Make a correct prediction first.');
    status = 'COLLECTED';
    awardUnits = grossUnits(row, state);
  } else {
    status = 'LEFT';
  }
  if (awardUnits > row.maxAwardUnits)
    throw new Error('Higher or Uglier payout exceeds its saved cap.');
  if (awardUnits)
    await moveGameWallet(
      tx,
      row.ownerId,
      wallet,
      row.practice,
      0n,
      awardUnits,
      row.id,
      'higher',
    );
  if (status !== 'ACTIVE') state.pending = null;
  return tx.arcadeHigherRound.update({
    where: { id: row.id },
    data: {
      state,
      correct,
      attempts: state.history.length,
      awardUnits,
      status,
      encountered,
      closedAt: status === 'ACTIVE' ? null : new Date(),
    },
  });
}

export async function applyHigher(access: ArcadeAccess, input: HigherCommand) {
  const saved =
    input.action === 'start'
      ? null
      : await db().arcadeHigherRound.findFirst({
          where: {
            id: input.id,
            OR: [
              { practice: true, ownerId: arcadePracticeOwner(access) },
              { practice: false, ownerId: access.discordId },
            ],
          },
          select: { practice: true },
        });
  if (input.action !== 'start' && !saved)
    throw new MawPilotError(404, 'Round unavailable.');
  const mode =
    input.action === 'start'
      ? input.mode
      : saved?.practice
        ? 'practice'
        : 'real';
  const practice = mode === 'practice';
  const ownerId = practice ? arcadePracticeOwner(access) : access.discordId;
  if (!arcadeCanUseRealCredits(access) && !practice)
    throw new MawPilotError(404, 'Round unavailable.');
  if (!practice) await assertDeploymentBinding();
  const run = (treasury?: bigint) =>
    db().$transaction(async (tx) => {
      await (practice
        ? lockPracticeWallet(tx, ownerId)
        : lockMawWallet(tx, ownerId));
      const wallet = await gameWallet(tx, access, practice);
      if (!wallet)
        throw new MawPilotError(
          input.action === 'start' ? 409 : 404,
          input.action === 'start'
            ? 'Open the Arcade Wallet to fund this mode.'
            : 'Round unavailable.',
        );
      if (input.action === 'start')
        return higherViewTx(
          tx,
          access,
          mode,
          await enter(tx, access, input, wallet, treasury),
        );
      const row = await tx.arcadeHigherRound.findFirst({
        where: { id: input.id, practice, ownerId },
      });
      if (!row) throw new MawPilotError(404, 'Round unavailable.');
      const played = await advance(tx, wallet, row, input);
      if (practice && played.closedAt) await refillPracticeWallet(tx, ownerId);
      return higherViewTx(tx, access, mode, played);
    });
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof TreasuryBalanceRequired)) throw error;
    return run(await readTreasuryBacking(error));
  }
}
