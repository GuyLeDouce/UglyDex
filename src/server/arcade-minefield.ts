import 'server-only';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import squigCatalog from '../../data/squigs.json';
import type {
  ArcadeMinefieldRound,
  ArcadeMawPilotWallet,
  Prisma,
} from '@/generated/prisma/client';
import {
  boardMessage,
  defaultSettings,
  maximumPayout,
  minefieldPayout,
  minefieldRewards,
  minefieldRewardTier,
  minefieldSquig,
  minefieldTiers,
  minefieldSettings,
  minefieldSize,
  minefieldStatuses,
  type MinefieldCommand,
  type MinefieldMode,
  type MinefieldProof,
  type MinefieldRoundView,
  type MinefieldSettings,
  type MinefieldView,
} from '@/domain/arcade-minefield';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import {
  practiceMaxRevision,
  practiceMaxUnits,
} from '@/domain/arcade-practice-ledger';
import type { ArcadeAccess } from './arcade-bridge';
import {
  activeMinefieldRound,
  activeQuizRun,
  boundWallet,
  lockMawWallet,
  MawPilotError,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';
import {
  lockPracticeWallet,
  persistentPracticeEnabled,
} from './arcade-practice-ledger';
import {
  arcadeTreasuryTopUpEnabled,
  readTreasuryBacking,
  TreasuryBalanceRequired,
} from './arcade-treasury';
import { db } from './db';
import { assertDeploymentBinding } from './deployment';

const realLimit = 10_000_000_000n;
const configKey = 'game';
const boardSchema = z.object({
  nonce: z.string().regex(/^[a-f0-9]{64}$/),
  hazards: z.array(z.number().int().min(0).max(24)).min(1).max(12),
  squigs: z.array(minefieldSquig).optional(),
});
const squigPool = new Map(
  minefieldTiers.map((tier) => [
    tier,
    squigCatalog.records
      .filter((squig) =>
        tier === 'legendary'
          ? squig.legendary && squig.rarityTier === tier
          : !squig.legendary && squig.rarityTier === tier,
      )
      .map((squig) => squig.tokenId),
  ]),
);
type Wallet = { units: bigint; revision: number; real?: ArcadeMawPilotWallet };
type Start = Extract<MinefieldCommand, { action: 'start' }>;
type Move = Exclude<MinefieldCommand, { action: 'start' }>;

export async function readMinefieldSettings(
  store: Pick<Prisma.TransactionClient, 'arcadeMinefieldSettings'> = db(),
) {
  const record = await store.arcadeMinefieldSettings.findUnique({
    where: { key: configKey },
  });
  return record ? minefieldSettings.parse(record.settings) : defaultSettings;
}

export async function saveMinefieldSettings(
  access: ArcadeAccess,
  settings: MinefieldSettings,
) {
  return db().$transaction(async (tx) => {
    const row = await tx.arcadeMinefieldSettings.upsert({
      where: { key: configKey },
      create: { key: configKey, settings },
      update: { settings },
    });
    await tx.operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        action: 'ARCADE_MINEFIELD_SETTINGS',
        subject: 'minefield',
        detail: settings,
      },
    });
    return minefieldSettings.parse(row.settings);
  });
}

function scale(practice: boolean) {
  return practice ? 8 : 100;
}

function credits(value: bigint, practice: boolean) {
  return Number(value) / scale(practice);
}

function newBoard(size: number) {
  const tiles = Array.from({ length: minefieldSize }, (_, index) => index);
  for (let index = 0; index < size; index++) {
    const draw = randomInt(index, tiles.length);
    [tiles[index], tiles[draw]] = [tiles[draw], tiles[index]];
  }
  const hazards = tiles.slice(0, size).sort((a, b) => a - b);
  const squigs = tiles
    .slice(size)
    .sort((a, b) => a - b)
    .map((index) => {
      const tier = minefieldRewardTier(randomInt(100));
      const tokens = squigPool.get(tier)!;
      return { index, tier, tokenId: tokens[randomInt(tokens.length)] };
    });
  return {
    nonce: randomBytes(32).toString('hex'),
    hazards,
    squigs,
  };
}

function payout(row: ArcadeMinefieldRound, safe: number, adjustment: number) {
  return minefieldPayout(
    row.entryUnits,
    row.hazards,
    safe,
    row.targetBps,
    adjustment,
  );
}

function roundDiscoveries(
  row: ArcadeMinefieldRound,
  board: MinefieldProof,
  hits: number[],
) {
  let adjustment = 0;
  let previous = 0n;
  const discoveries: MinefieldRoundView['discoveries'] = [];
  const byTile = new Map(board.squigs?.map((squig) => [squig.index, squig]));
  for (const index of hits) {
    const squig = byTile.get(index);
    if (!squig) continue;
    adjustment += minefieldRewards[squig.tier].adjustment;
    const gross = payout(row, discoveries.length + 1, adjustment);
    discoveries.push({
      ...squig,
      added: credits(gross - previous, row.practice),
    });
    previous = gross;
  }
  return { adjustment, discoveries };
}

function visible(row: ArcadeMinefieldRound): MinefieldRoundView {
  const status = z.enum(minefieldStatuses).parse(row.status);
  const open = status === 'ACTIVE';
  const board = boardSchema.parse(row.board);
  const rarity = !!board.squigs;
  const { adjustment, discoveries } = roundDiscoveries(row, board, row.hits);
  const next = (bonus: number) =>
    credits(payout(row, row.safe + 1, adjustment + bonus), row.practice);
  return {
    id: row.id,
    mode: row.practice ? 'practice' : 'real',
    status,
    entry: credits(row.entryUnits, row.practice),
    hazards: row.hazards,
    targetBps: row.targetBps,
    opened: row.hits,
    commitment: row.commitment,
    proof: open ? null : board,
    rarity,
    discoveries,
    payout: credits(
      open ? payout(row, row.safe, adjustment) : row.awardUnits,
      row.practice,
    ),
    next: open
      ? [
          next(rarity ? minefieldRewards.common.adjustment : 0),
          next(rarity ? minefieldRewards.legendary.adjustment : 0),
        ]
      : null,
    award: credits(row.awardUnits, row.practice),
    startedAt: row.createdAt.toISOString(),
  };
}

async function walletFor(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  practice: boolean,
): Promise<Wallet | null> {
  if (practice)
    return tx.arcadePracticeWallet.findUnique({
      where: { ownerId: access.discordId },
      select: { units: true, revision: true },
    });
  const config = pilotConfig();
  const wallet = config && (await boundWallet(tx, access, config));
  return wallet
    ? { units: wallet.units, revision: wallet.revision, real: wallet }
    : null;
}

async function enteredToday(
  tx: Prisma.TransactionClient,
  ownerId: string,
  practice: boolean,
) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const sums = await tx.arcadeMinefieldRound.aggregate({
    where: { ownerId, practice, createdAt: { gte: today } },
    _sum: { entryUnits: true },
  });
  return sums._sum.entryUnits ?? 0n;
}

async function competingRound(
  tx: Prisma.TransactionClient,
  ownerId: string,
  practice: boolean,
) {
  if (practice) return null;
  if (await activeQuizRun(tx, ownerId))
    return 'Finish InSquigniation before starting Portal Hunt.';
  if (await pendingMawExchange(tx, ownerId))
    return 'Wait for the CHARM exchange to finish.';
  return null;
}

async function view(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  mode: MinefieldMode,
  selected?: ArcadeMinefieldRound,
): Promise<MinefieldView> {
  const ownerId = access.discordId;
  const practice = mode === 'practice';
  const historyWhere = { ownerId, practice };
  const [settings, wallet] = await Promise.all([
    readMinefieldSettings(tx),
    walletFor(tx, access, practice),
  ]);
  if (!wallet)
    return {
      settings,
      available: false,
      balance: 0,
      revision: 0,
      remainingEntry: 0,
      blocked: practice
        ? 'Open the Arcade Wallet to fund your Practice balance.'
        : 'Open the Arcade Wallet to check your admin Real Credits access and balance.',
      round: null,
      history: [],
      stats: {
        played: 0,
        escapes: 0,
        hits: 0,
        bestMultiplier: 0,
        mostSafe: 0,
        entered: 0,
        returned: 0,
      },
    };
  const [active, history, entered, blocked, stats] = await Promise.all([
    activeMinefieldRound(tx, ownerId, practice),
    tx.arcadeMinefieldRound.findMany({
      where: historyWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 16,
    }),
    enteredToday(tx, ownerId, practice),
    competingRound(tx, ownerId, practice),
    tx.$queryRaw<
      Array<{
        played: bigint;
        escapes: bigint;
        hits: bigint;
        best: number;
        most: number;
        entered: bigint;
        returned: bigint;
      }>
    >`
      SELECT count(*) AS played,
        count(*) FILTER (WHERE status IN ('CASHED_OUT', 'CLEARED')) AS escapes,
        count(*) FILTER (WHERE status = 'HAZARD') AS hits,
        COALESCE(max("awardUnits"::float8 / "entryUnits"), 0) AS best,
        COALESCE(max(safe), 0) AS most,
        COALESCE(sum("entryUnits"), 0)::bigint AS entered,
        COALESCE(sum("awardUnits"), 0)::bigint AS returned
      FROM "ArcadeMinefieldRound" WHERE "ownerId" = ${ownerId} AND practice = ${practice} AND "closedAt" IS NOT NULL`,
  ]);
  const latest = active ?? selected ?? history[0];
  const [totals] = stats;
  return {
    settings,
    available:
      !!wallet &&
      settings.enabled &&
      (practice
        ? settings.practice && persistentPracticeEnabled()
        : settings.real),
    balance: credits(wallet?.units ?? 0n, practice),
    revision: wallet?.revision ?? 0,
    remainingEntry: Math.max(
      0,
      settings.dailyEntryLimit - credits(entered, practice),
    ),
    blocked,
    round: latest ? visible(latest) : null,
    history: history.map(visible),
    stats: {
      played: Number(totals.played),
      escapes: Number(totals.escapes),
      hits: Number(totals.hits),
      bestMultiplier: totals.best,
      mostSafe: totals.most,
      entered: credits(totals.entered, practice),
      returned: credits(totals.returned, practice),
    },
  };
}

export function minefieldView(access: ArcadeAccess, mode: MinefieldMode) {
  return db().$transaction((tx) => view(tx, access, mode), {
    isolationLevel: 'RepeatableRead',
  });
}

async function moveWallet(
  tx: Prisma.TransactionClient,
  ownerId: string,
  wallet: Wallet,
  practice: boolean,
  stake: bigint,
  award: bigint,
  id: string,
  backing?: bigint,
) {
  const units = wallet.units - stake + award;
  const revision = wallet.revision + 1;
  if (practice) {
    if (
      units < 0n ||
      units > BigInt(practiceMaxUnits) ||
      revision > practiceMaxRevision
    )
      throw new MawPilotError(409, 'Practice wallet limit reached.');
    await tx.arcadePracticeWallet.update({
      where: { ownerId },
      data: { units, revision },
    });
    await tx.arcadePracticeEntry.create({
      data: {
        ownerId,
        revision,
        kind: stake ? 'MINE_ENTRY' : 'MINE_PAY',
        stakeUnits: stake,
        awardUnits: award,
        balanceUnits: units,
        request: { roundId: id },
        response: { roundId: id },
      },
    });
  } else {
    if (
      units < 0n ||
      !wallet.real ||
      units > (backing ?? wallet.real.backingUnits) ||
      revision > mawRevisionLimit
    )
      throw new MawPilotError(409, 'Real Credits could not settle this round.');
    await tx.arcadeMawPilotWallet.update({
      where: { ownerId },
      data: {
        units,
        revision,
        ...(backing !== undefined && { backingUnits: backing }),
      },
    });
  }
}

async function enter(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  command: Start,
  wallet: Wallet,
  treasury?: bigint,
) {
  const ownerId = access.discordId;
  const practice = command.mode === 'practice';
  const existing = await tx.arcadeMinefieldRound.findFirst({
    where: { id: command.id, ownerId },
  });
  if (existing) {
    if (
      existing.practice !== practice ||
      existing.entryUnits !== BigInt(command.entry * scale(practice)) ||
      existing.hazards !== command.hazards
    )
      throw new MawPilotError(
        409,
        'This entry ID was already used with other settings.',
      );
    return existing;
  }
  const active = await activeMinefieldRound(tx, ownerId, practice);
  if (active) return active;
  const settings = await readMinefieldSettings(tx);
  if (
    !settings.enabled ||
    !(practice
      ? settings.practice && persistentPracticeEnabled()
      : settings.real)
  )
    throw new MawPilotError(409, 'New rounds in this mode are paused.');
  if (
    !settings.entries.includes(command.entry) ||
    command.entry > settings.entryLimit ||
    !settings.hazards.includes(command.hazards)
  )
    throw new MawPilotError(400, 'Choose an available bet and difficulty.');
  if (
    maximumPayout(command.entry, command.hazards, settings.targetBps, true) >
    BigInt(settings.payoutLimit) * 100n
  )
    throw new MawPilotError(
      409,
      'This combination exceeds the full-board payout limit.',
    );
  if (
    wallet.revision !== command.revision ||
    wallet.revision >= (practice ? practiceMaxRevision : mawRevisionLimit) - 1
  )
    throw new MawPilotError(
      409,
      'The wallet changed. Review the balance and try again.',
    );
  const obstacle = await competingRound(tx, ownerId, practice);
  if (obstacle) throw new MawPilotError(409, obstacle);
  const entryUnits = BigInt(command.entry * scale(practice));
  if (wallet.units < entryUnits)
    throw new MawPilotError(409, 'Insufficient Credits.');
  if (
    (await enteredToday(tx, ownerId, practice)) + entryUnits >
    BigInt(settings.dailyEntryLimit * scale(practice))
  )
    throw new MawPilotError(
      409,
      'The daily Portal Hunt entry limit has been reached.',
    );
  const maxAwardUnits = minefieldPayout(
    entryUnits,
    command.hazards,
    minefieldSize - command.hazards,
    settings.targetBps,
    (minefieldSize - command.hazards) * minefieldRewards.legendary.adjustment,
  );
  const required = wallet.units - entryUnits + maxAwardUnits;
  if (required > (practice ? BigInt(practiceMaxUnits) : realLimit))
    throw new MawPilotError(
      409,
      'The maximum payout exceeds the wallet limit.',
    );
  let backing = wallet.real?.backingUnits;
  if (wallet.real && backing !== undefined && required > backing) {
    if (!arcadeTreasuryTopUpEnabled())
      throw new MawPilotError(
        409,
        'The Arcade reserve cannot cover this full-board payout.',
      );
    // The wallet is bound to the DRIP member on the reviewed treasury deposit.
    if (treasury === undefined)
      throw new TreasuryBalanceRequired(wallet.real, false);
    const quiz = await tx.arcadeQuizReserve.findUnique({ where: { ownerId } });
    if (treasury < (required + (quiz?.units ?? 0n)) * 10n ** 16n)
      throw new MawPilotError(
        409,
        'The CHARM treasury cannot cover this full-board payout.',
      );
    backing = required;
  }
  const board = newBoard(command.hazards);
  const commitment = createHash('sha256')
    .update(boardMessage(command.id, board.nonce, board.hazards, board.squigs))
    .digest('hex');
  const row = await tx.arcadeMinefieldRound.create({
    data: {
      id: command.id,
      ownerId,
      practice,
      entryUnits,
      hazards: command.hazards,
      targetBps: settings.targetBps,
      maxAwardUnits,
      status: 'ACTIVE',
      board,
      commitment,
    },
  });
  await moveWallet(
    tx,
    ownerId,
    wallet,
    practice,
    entryUnits,
    0n,
    row.id,
    backing,
  );
  return row;
}

async function play(
  tx: Prisma.TransactionClient,
  wallet: Wallet,
  row: ArcadeMinefieldRound,
  command: Move,
) {
  if (row.closedAt || row.hits.length !== command.step) return row;
  const hits = [...row.hits];
  const board = boardSchema.parse(row.board);
  let safe = row.safe;
  let status = 'ACTIVE';
  if (command.action === 'dig') {
    if (hits.includes(command.index)) return row;
    hits.push(command.index);
    if (board.hazards.includes(command.index)) status = 'HAZARD';
    else if (++safe === minefieldSize - row.hazards) status = 'CLEARED';
  } else if (command.action === 'cashout') {
    if (!safe) throw new MawPilotError(409, 'Find a Squig before cashing out.');
    status = 'CASHED_OUT';
  } else {
    status = 'LEFT';
  }
  const awardUnits =
    status === 'CASHED_OUT' || status === 'CLEARED'
      ? payout(row, safe, roundDiscoveries(row, board, hits).adjustment)
      : 0n;
  if (awardUnits) {
    if (awardUnits > row.maxAwardUnits)
      throw new MawPilotError(
        409,
        'Payout is unavailable. Your round is saved.',
      );
    await moveWallet(
      tx,
      row.ownerId,
      wallet,
      row.practice,
      0n,
      awardUnits,
      row.id,
    );
  }
  return tx.arcadeMinefieldRound.update({
    where: { id: row.id },
    data: {
      status,
      hits,
      safe,
      awardUnits,
      closedAt: status === 'ACTIVE' ? null : new Date(),
    },
  });
}

export async function applyMinefield(
  access: ArcadeAccess,
  command: MinefieldCommand,
) {
  const ownerId = access.discordId;
  const existing =
    command.action === 'start'
      ? null
      : await db().arcadeMinefieldRound.findFirst({
          where: { id: command.id, ownerId },
          select: { practice: true },
        });
  if (command.action !== 'start' && !existing)
    throw new MawPilotError(404, 'Round unavailable.');
  const practice =
    command.action === 'start'
      ? command.mode === 'practice'
      : existing!.practice;
  const mode = practice ? 'practice' : 'real';
  if (!practice) await assertDeploymentBinding();
  const run = (treasury?: bigint) =>
    db().$transaction(async (tx) => {
      await (practice
        ? lockPracticeWallet(tx, ownerId)
        : lockMawWallet(tx, ownerId));
      const wallet = await walletFor(tx, access, practice);
      if (!wallet)
        throw new MawPilotError(
          command.action === 'start' ? 409 : 404,
          command.action === 'start'
            ? 'Open the Arcade Wallet to fund this mode.'
            : 'Round unavailable.',
        );
      if (command.action === 'start')
        return view(
          tx,
          access,
          mode,
          await enter(tx, access, command, wallet, treasury),
        );
      const current = await tx.arcadeMinefieldRound.findFirst({
        where: { id: command.id, ownerId, practice },
      });
      if (!current) throw new MawPilotError(404, 'Round unavailable.');
      return view(tx, access, mode, await play(tx, wallet, current, command));
    });
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof TreasuryBalanceRequired)) throw error;
    return run(await readTreasuryBacking(error));
  }
}
