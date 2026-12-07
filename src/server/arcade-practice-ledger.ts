import 'server-only';
import { db } from './db';
import { mawRound, roundCost } from '../../public/arcade/maw/engine.js';
import { activeHigherRound, activeMinefieldRound } from './arcade-maw-pilot';
import { callArcade, type ArcadeAccess } from './arcade-bridge';
import type { Prisma } from '@/generated/prisma/client';
import {
  creditUnits,
  discoverPracticePortraits,
  emptyPracticeState,
  practiceBalanceAfter,
  practiceGameState,
  practiceMaxRevision,
  persistentPracticeRules,
  purchasePracticeBonus,
  type PracticeGameState,
  practiceStateView,
  verifyPracticePacket,
  type PracticeOperation,
} from '@/domain/arcade-practice-ledger';

import {
  activePracticeQuiz,
  lockPracticeWallet,
  persistentPracticeEnabled,
  refillPracticeWallet,
} from './arcade-practice-bank';
export {
  lockPracticeWallet,
  persistentPracticeEnabled,
} from './arcade-practice-bank';

export class PracticeLedgerError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fail(status: number, message: string): never {
  throw new PracticeLedgerError(status, message);
}

/** Recover earlier free-spin discoveries from immutable server records.
 * Existing wallets need no migration or reset. Once written, the archive
 * is part of the same atomic game state as balance and bonus progress.
 */
async function withPracticeArchive(
  store: Pick<Prisma.TransactionClient, 'arcadePracticeEntry'>,
  ownerId: string,
  state: PracticeGameState,
) {
  if (state.archive !== undefined) return state;
  const old = await store.arcadePracticeEntry.findMany({
    where: {
      ownerId,
      kind: 'SPIN',
      response: { path: ['free'], equals: true },
    },
    select: { response: true },
  });
  return {
    ...state,
    archive: old.reduce(
      (found, entry) => discoverPracticePortraits(found, entry.response),
      [] as number[],
    ),
  };
}

function entryKind(kind: string, request: unknown) {
  if (
    kind === 'FUND' &&
    request &&
    typeof request === 'object' &&
    'kind' in request &&
    request.kind === 'RESET'
  )
    return 'RESET';
  if (
    kind === 'SPIN' &&
    request &&
    typeof request === 'object' &&
    'kind' in request &&
    request.kind === 'MAW_ROUND'
  )
    return 'MAW_ROUND';
  return kind === 'SPIN' &&
    request &&
    typeof request === 'object' &&
    'kind' in request &&
    request.kind === 'BUY_BONUS'
    ? 'BUY_BONUS'
    : kind;
}

/** Private personal-best board; no other collector, public ranks or prizes. */
export async function practiceStatistics(access: ArcadeAccess) {
  const ownerId = access.discordId;
  const spinWhere = {
    ownerId,
    kind: 'SPIN',
    OR: [
      { request: { path: ['kind'], equals: 'SPIN' } },
      { request: { path: ['kind'], equals: 'MAW_ROUND' } },
    ],
  };
  const [spins, purchases, totals, best] = await Promise.all([
    db().arcadePracticeEntry.count({ where: spinWhere }),
    db().arcadePracticeEntry.count({
      where: {
        ownerId,
        kind: 'SPIN',
        OR: [
          { request: { path: ['kind'], equals: 'BUY_BONUS' } },
          {
            AND: [
              { request: { path: ['kind'], equals: 'MAW_ROUND' } },
              { request: { path: ['buyBonus'], equals: true } },
            ],
          },
        ],
      },
    }),
    db().arcadePracticeEntry.aggregate({
      where: { ownerId, kind: 'SPIN' },
      _sum: { stakeUnits: true, awardUnits: true },
    }),
    db().arcadePracticeEntry.findMany({
      where: { ...spinWhere, awardUnits: { gt: 0n } },
      orderBy: [{ awardUnits: 'desc' }, { revision: 'asc' }],
      take: 10,
      select: { revision: true, awardUnits: true, createdAt: true },
    }),
  ]);
  return {
    spins,
    purchases,
    spent: Number(totals._sum.stakeUnits ?? 0n) / 8,
    won: Number(totals._sum.awardUnits ?? 0n) / 8,
    best: best.map((entry, index) => ({
      rank: index + 1,
      revision: entry.revision,
      award: Number(entry.awardUnits) / 8,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

/** Read-only, never creates a wallet or credits. Stable owner key survives
 * a collector profile merge. No link to DRIP or marketplace balances. */
export async function practiceWalletView(access: ArcadeAccess) {
  const row = await db().arcadePracticeWallet.findUnique({
    where: { ownerId: access.discordId },
  });
  const entries = row
    ? await db().arcadePracticeEntry.findMany({
        where: { ownerId: access.discordId },
        orderBy: { revision: 'desc' },
        take: 20,
        select: {
          revision: true,
          kind: true,
          request: true,
          stakeUnits: true,
          awardUnits: true,
          balanceUnits: true,
          createdAt: true,
        },
      })
    : [];
  return {
    practice: true as const,
    nonRedeemable: true as const,
    enabled: persistentPracticeEnabled(),
    state: practiceStateView(
      row?.units ?? 0n,
      row?.revision ?? 0,
      row
        ? await withPracticeArchive(
            db(),
            access.discordId,
            practiceGameState.parse(row.gameState),
          )
        : emptyPracticeState(),
    ),
    rules: persistentPracticeRules,
    statistics: await practiceStatistics(access),
    entries: entries.map((e) => ({
      revision: e.revision,
      kind: entryKind(e.kind, e.request),
      stake: Number(e.stakeUnits) / 8,
      award: Number(e.awardUnits) / 8,
      balance: Number(e.balanceUnits) / 8,
      createdAt: e.createdAt.toISOString(),
    })),
  };
}

export async function applyPracticeOperation(
  access: ArcadeAccess,
  op: PracticeOperation,
) {
  if (!persistentPracticeEnabled())
    fail(503, 'Persistent practice is disabled.');
  // One lock per authenticated Discord owner. The stateless engine call has
  // no outside mutation; a lost response or rolled-back tx cannot debit twice.
  return db().$transaction(
    async (tx) => {
      await lockPracticeWallet(tx, access.discordId);
      if (!persistentPracticeEnabled())
        fail(503, 'Persistent practice is disabled.');
      const row = await tx.arcadePracticeWallet.upsert({
        where: { ownerId: access.discordId },
        create: {
          ownerId: access.discordId,
          gameState: json(emptyPracticeState()),
        },
        update: {},
      });
      if (op.revision !== row.revision) {
        // A completed spin can be followed in the same transaction by a refill.
        const last =
          row.revision === op.revision + 2
            ? await tx.arcadePracticeEntry.findUnique({
                where: {
                  ownerId_revision: {
                    ownerId: access.discordId,
                    revision: row.revision,
                  },
                },
              })
            : null;
        if (
          row.revision === op.revision + 1 ||
          (last && entryKind(last.kind, last.request) === 'RESET')
        ) {
          const entry = await tx.arcadePracticeEntry.findUnique({
            where: {
              ownerId_revision: {
                ownerId: access.discordId,
                revision: op.revision + 1,
              },
            },
          });
          if (
            entry &&
            entryKind(entry.kind, entry.request) === op.kind &&
            Object.entries(op).every(
              ([k, v]) => (entry.request as Record<string, unknown>)[k] === v,
            )
          )
            return entry.response;
        }
        fail(409, 'Practice wallet changed. Refresh its current state.');
      }
      if (row.revision >= practiceMaxRevision)
        fail(409, 'Practice ledger limit reached.');
      if (await activeMinefieldRound(tx, access.discordId, true))
        fail(409, 'Finish your practice Portal Hunt round first.');
      if (await activeHigherRound(tx, access.discordId, true))
        fail(409, 'Finish your practice Higher or Uglier round first.');
      if (await activePracticeQuiz(tx, access.discordId))
        fail(409, 'Finish your Practice interview first.');
      let state = await withPracticeArchive(
        tx,
        access.discordId,
        practiceGameState.parse(row.gameState),
      );
      let stake = 0n,
        award = 0n;
      let packet: Record<string, unknown> = {};
      if (op.kind === 'FUND') {
        // Explicit, owner-confirmed, isolated test funding; no automatic credit.
        award = creditUnits(op.amount);
      } else if (op.kind === 'MAW_ROUND') {
        if (state.free > 0)
          fail(409, 'Finish the original Maw practice bonus first.');
        const cost = roundCost(op.bet, op);
        stake = creditUnits(cost / 100);
        if (row.units < stake)
          fail(409, 'Insufficient Practice Credits for this wager.');
        const round = mawRound(undefined, op);
        const winCents = Math.round(round.total * 100) * op.bet;
        // One eighth-credit is 25 two-hundredths. Keep the exact slot award
        // across spins while the shared ledger settles in whole eighths.
        const subunits = winCents * 2 + (state.mawRemainder ?? 0);
        award = BigInt(Math.floor(subunits / 25));
        state = { ...state, mawRemainder: subunits % 25 };
        packet = { round, stakeUnits: cost, awardUnits: winCents };
      } else if (op.kind === 'BUY_BONUS') {
        if (state.free > 0)
          fail(409, 'Finish the current practice bonus first.');
        const purchase = purchasePracticeBonus(state, op.bet);
        if (row.units < purchase.stake)
          fail(409, 'Insufficient practice credits for Feeding Frenzy.');
        stake = purchase.stake;
        state = purchase.next;
        packet = { bonusPurchased: true };
      } else {
        const free = state.free > 0;
        if (free && op.bet !== state.bet)
          fail(409, 'Finish the current practice bonus first.');
        stake = free ? 0n : creditUnits(op.bet);
        if (row.units < stake)
          fail(409, 'Insufficient Practice Credits for this wager.');
        const result = await callArcade(access, 'mawPracticeSpin', {
          practice: true,
          bet: op.bet,
          portalOnly: free,
          state: { ...state, revision: row.revision },
        });
        if (!result.ok)
          fail(502, 'Practice engine unavailable. No credits were changed.');
        const verified = verifyPracticePacket(
          result.data,
          state,
          op.bet,
          row.revision,
        );
        state = verified.next;
        award = verified.award;
        stake = verified.stake;
        packet = verified.packet;
      }
      let balance: bigint;
      try {
        balance = practiceBalanceAfter(row.units, stake, award);
      } catch {
        return fail(
          409,
          'Practice wallet limit reached. No credits were changed.',
        );
      }
      const revision = row.revision + 1;
      if (!persistentPracticeEnabled())
        fail(503, 'Persistent practice is disabled.');
      const saved = await tx.arcadePracticeWallet.update({
        where: { ownerId: access.discordId },
        data: { units: balance, revision, gameState: json(state) },
      });
      const final =
        op.kind !== 'FUND'
          ? ((await refillPracticeWallet(tx, access.discordId, saved)) ?? saved)
          : saved;
      const response = {
        ...packet,
        practice: true,
        nonRedeemable: true,
        rules: persistentPracticeRules,
        state: practiceStateView(
          final.units,
          final.revision,
          final.revision === revision
            ? state
            : practiceGameState.parse(final.gameState),
        ),
      };
      await tx.arcadePracticeEntry.create({
        data: {
          ownerId: access.discordId,
          revision,
          kind: op.kind === 'FUND' ? 'FUND' : 'SPIN',
          stakeUnits: stake,
          awardUnits: award,
          balanceUnits: balance,
          request: json(op),
          response: json(response),
        },
      });
      return response;
    },
    { maxWait: 5000, timeout: 15000 },
  );
}
