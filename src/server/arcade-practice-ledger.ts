import 'server-only';
import { db } from './db';
import { callArcade, type ArcadeAccess } from './arcade-bridge';
import type { Prisma } from '@/generated/prisma/client';
import {
  creditUnits,
  emptyPracticeState,
  practiceBalanceAfter,
  practiceGameState,
  practiceMaxRevision,
  practiceRules,
  practiceStateView,
  verifyPracticePacket,
  type PracticeOperation,
} from '@/domain/arcade-practice-ledger';

export function persistentPracticeEnabled() {
  return process.env.ARCADE_PERSISTENT_PRACTICE_ENABLED === '1';
}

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
      row ? practiceGameState.parse(row.gameState) : emptyPracticeState(),
    ),
    rules: practiceRules,
    entries: entries.map((e) => ({
      revision: e.revision,
      kind: e.kind,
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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'arcade-practice:' + access.discordId},0))`;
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
        // Replay only the immediately preceding identical committed operation.
        if (row.revision === op.revision + 1) {
          const entry = await tx.arcadePracticeEntry.findUnique({
            where: {
              ownerId_revision: {
                ownerId: access.discordId,
                revision: row.revision,
              },
            },
          });
          if (
            entry &&
            entry.kind === op.kind &&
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
      let state = practiceGameState.parse(row.gameState);
      let stake = 0n,
        award = 0n;
      let packet: Record<string, unknown> = {};
      if (op.kind === 'FUND') {
        // Explicit, owner-confirmed, isolated test funding; no automatic credit.
        award = creditUnits(op.amount);
      } else {
        const free = state.free > 0;
        if (free && op.bet !== state.bet)
          fail(409, 'Finish the current practice bonus first.');
        stake = free ? 0n : creditUnits(op.bet);
        if (row.units < stake)
          fail(
            409,
            'Insufficient practice credits. Fund your test wallet first.',
          );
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
      const response = {
        ...packet,
        practice: true,
        nonRedeemable: true,
        rules: practiceRules,
        state: practiceStateView(balance, revision, state),
      };
      if (!persistentPracticeEnabled())
        fail(503, 'Persistent practice is disabled.');
      await tx.arcadePracticeWallet.update({
        where: { ownerId: access.discordId },
        data: { units: balance, revision, gameState: json(state) },
      });
      await tx.arcadePracticeEntry.create({
        data: {
          ownerId: access.discordId,
          revision,
          kind: op.kind,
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
