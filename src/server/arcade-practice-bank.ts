import 'server-only';
import type { ArcadePracticeWallet, Prisma } from '@/generated/prisma/client';
import {
  creditUnits,
  emptyPracticeState,
  practiceGameState,
  practiceMaxRevision,
} from '@/domain/arcade-practice-ledger';
import { arcadePracticeOwner, type ArcadeAccess } from './arcade-bridge';
import { db } from './db';

const floor = creditUnits(10);
const bankroll = creditUnits(1000);

export function persistentPracticeEnabled() {
  return process.env.ARCADE_PERSISTENT_PRACTICE_ENABLED === '1';
}

export function lockPracticeWallet(
  tx: Prisma.TransactionClient,
  ownerId: string,
) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'arcade-practice:' + ownerId},0))`;
}

export function activePracticeQuiz(
  tx: Prisma.TransactionClient,
  ownerId: string,
) {
  return tx.arcadePracticeQuizRun.findFirst({
    where: { ownerId, closedAt: null },
  });
}

export async function hasPracticeBonus(
  tx: Prisma.TransactionClient,
  ownerId: string,
) {
  const wallet = await tx.arcadePracticeWallet.findUnique({
    where: { ownerId },
    select: { gameState: true },
  });
  return !!wallet && practiceGameState.parse(wallet.gameState).free > 0;
}

/** Requires the owner practice ledger lock. Active rounds and free spins settle first. */
export async function refillPracticeWallet(
  tx: Prisma.TransactionClient,
  ownerId: string,
  known?: ArcadePracticeWallet,
) {
  if (!persistentPracticeEnabled()) return null;
  const row =
    known ??
    (await tx.arcadePracticeWallet.upsert({
      where: { ownerId },
      create: { ownerId, gameState: emptyPracticeState() },
      update: {},
    }));
  if (
    row.units >= floor ||
    row.revision >= practiceMaxRevision ||
    practiceGameState.parse(row.gameState).free > 0
  )
    return row;
  const where = { ownerId, practice: true, closedAt: null };
  if (
    (await tx.arcadeMinefieldRound.findFirst({
      where,
      select: { id: true },
    })) ||
    (await tx.arcadeHigherRound.findFirst({ where, select: { id: true } })) ||
    (await activePracticeQuiz(tx, ownerId))
  )
    return row;

  const state = practiceGameState.parse(row.gameState);
  const reset = await tx.arcadePracticeWallet.update({
    where: { ownerId },
    data: {
      units: bankroll,
      revision: { increment: 1 },
      ...(state.mawRemainder && { gameState: { ...state, mawRemainder: 0 } }),
    },
  });
  await tx.arcadePracticeEntry.create({
    data: {
      ownerId,
      revision: reset.revision,
      kind: 'FUND',
      stakeUnits: 0n,
      awardUnits: bankroll - row.units,
      balanceUnits: bankroll,
      request: { kind: 'RESET', previousRevision: row.revision },
      response: { balance: 1000 },
    },
  });
  return reset;
}

export async function openPracticeWallet(access: ArcadeAccess) {
  if (!persistentPracticeEnabled()) return null;
  const ownerId = arcadePracticeOwner(access);
  return db().$transaction(async (tx) => {
    await lockPracticeWallet(tx, ownerId);
    return refillPracticeWallet(tx, ownerId);
  });
}
