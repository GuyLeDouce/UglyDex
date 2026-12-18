import 'server-only';
import type { ArcadeWeeklyPrize, Prisma } from '@/generated/prisma/client';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import {
  practiceMaxRevision,
  practiceMaxUnits,
} from '@/domain/arcade-practice-ledger';
import { db } from './db';
import { assertDeploymentBinding } from './deployment';
import { errorCode, log } from './log';
import { rankedArcadeWeek, type Game } from './arcade-leaderboards';
import { holderReserveLimit } from './arcade-bridge';
import { lockPracticeWallet } from './arcade-practice-bank';
import {
  activeHigherRound,
  activeMinefieldRound,
  boundWallet,
  ensureHolderWallet,
  verifiedSources,
  lockMawWallet,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';
import {
  arcadeLiabilities,
  arcadeTreasuryTopUpEnabled,
  assertArcadeCoverage,
  readTreasuryBacking,
  TreasuryBalanceRequired,
  isHolderWallet,
} from './arcade-treasury';

type Proof = { atoms: bigint; revision: bigint; expires: number };
type Tx = Prisma.TransactionClient;
type Winner = {
  game: Game;
  ownerId: string;
  discord: string | null;
  member: string | null;
  source: string | null;
  walletMember: string | null;
};

// Allocate indivisible ledger units in achievement order. For mixed Practice
// ties each currency gets only its proportional share of the single pool.
async function awards(tx: Tx, resetAt: Date, practice: boolean) {
  const realm = process.env.DRIP_REALM_ID;
  if (!realm) throw Error('ARCADE_REALM_UNAVAILABLE');
  const winners = await tx.$queryRaw<Winner[]>`
 ${rankedArcadeWeek(practice, new Date(+resetAt - 1))},
 connections AS (
 SELECT 'w'||left(translate(encode(sha256(convert_to(c.id::text,'UTF8')),'base64'),'+/','-_'),19) AS key,
 min(i."externalId") AS discord,d."dripMemberId" AS member,d.source
 FROM "Collector" c JOIN "ExternalIdentity" i ON i."collectorId"=c.id
 JOIN "DripIdentity" d ON d."collectorId"=c.id AND d."realmId"=${realm}
 WHERE c."mergedIntoCollectorId" IS NULL AND c."discordTrackingConsent"
 AND i.provider='DISCORD' AND i."authenticatedAt" IS NOT NULL
 AND i."linkedAt" < (${resetAt}::timestamptz AT TIME ZONE 'UTC')
 AND d.status='RESOLVED' AND d."firstObservedAt" < (${resetAt}::timestamptz AT TIME ZONE 'UTC')
 GROUP BY c.id,d."dripMemberId",d.source HAVING count(*)=1
 )
 SELECT r.game,r."ownerId",c.discord,c.member,c.source,w."memberId" AS "walletMember"
 FROM ranked r LEFT JOIN connections c ON
 (CASE WHEN ${practice} AND left(r."ownerId",1)='w' THEN c.key ELSE c.discord END)=r."ownerId"
 LEFT JOIN "ArcadeMawPilotWallet" w ON w."ownerId"=r."ownerId"
 WHERE r.rank=1 ORDER BY r.game,r.position`;
  const rows: Prisma.ArcadeWeeklyPrizeCreateManyInput[] = [];
  for (const game of new Set(winners.map((w) => w.game))) {
    const tied = winners.filter((w) => w.game === game);
    const recipients = tied.map((w) => {
      const connected =
        w.discord &&
        /^\d{17,20}$/.test(w.discord) &&
        w.member &&
        /^[\da-f]{24}$/i.test(w.member) &&
        verifiedSources.has(w.source ?? '');
      return {
        resetAt,
        game,
        practice,
        ownerId: w.ownerId,
        tied: tied.length,
        real: !practice || !!connected,
        destination: practice && connected ? w.discord! : w.ownerId,
        memberId: practice ? (connected ? w.member : null) : w.walletMember,
      };
    });
    for (const real of [true, false]) {
      const group = recipients.filter((r) => r.real === real);
      const pool = real ? (practice ? 50000 : 200000) : 16000;
      const base = Math.floor(pool / tied.length);
      const extra = Math.floor(
        ((pool % tied.length) * group.length) / tied.length,
      );
      group.forEach((r, i) =>
        rows.push({ ...r, units: BigInt(base + Number(i < extra)) }),
      );
    }
  }
  return rows;
}

// Snapshot the whole week and advance the calendar atomically, even for empty
// weeks. A restart can catch up without ever reclassifying an existing prize.
async function closeWeek(tx: Tx) {
  const [due] = await tx.$queryRaw<{ reset: Date }[]>`
 SELECT "nextReset" AS reset FROM "ArcadePrizeSchedule"
 WHERE id=1 AND "nextReset" <= now()-interval '10 seconds' FOR UPDATE SKIP LOCKED`;
  if (!due) return null;
  const rows = [
    ...(await awards(tx, due.reset, true)),
    ...(await awards(tx, due.reset, false)),
  ];
  if (rows.length) await tx.arcadeWeeklyPrize.createMany({ data: rows });
  await tx.$executeRaw`UPDATE "ArcadePrizeSchedule" SET "nextReset" =
 (("nextReset" AT TIME ZONE 'America/Toronto') + interval '7 days') AT TIME ZONE 'America/Toronto' WHERE id=1`;
  return { reset: due.reset.toISOString(), prizes: rows.length };
}

async function payPractice(tx: Tx, p: ArcadeWeeklyPrize) {
  const ownerId = p.destination;
  await lockPracticeWallet(tx, ownerId);
  const wallet = await tx.arcadePracticeWallet.findUniqueOrThrow({
    where: { ownerId },
  });
  const units = wallet.units + p.units;
  if (
    units > BigInt(practiceMaxUnits) ||
    wallet.revision >= practiceMaxRevision
  )
    throw Error('PRACTICE_LIMIT');
  const revision = wallet.revision + 1;
  await tx.arcadePracticeWallet.update({
    where: { ownerId },
    data: { units, revision },
  });
  await tx.arcadePracticeEntry.create({
    data: {
      ownerId,
      revision,
      kind: 'FUND',
      stakeUnits: 0n,
      awardUnits: p.units,
      balanceUnits: units,
      request: {
        kind: 'WEEKLY_PRIZE',
        game: p.game,
        resetAt: p.resetAt.toISOString(),
      },
      response: { balance: Number(units) / 8 },
    },
  });
  return revision;
}

async function payReal(tx: Tx, p: ArcadeWeeklyPrize, proof?: Proof) {
  const config = pilotConfig();
  const discordId = p.destination;
  if (!config || !p.memberId || !/^\d{17,20}$/.test(discordId))
    throw Error('PRIZE_BINDING');
  await lockMawWallet(tx, discordId);
  const identity = await tx.externalIdentity.findUnique({
    where: {
      provider_externalId: { provider: 'DISCORD', externalId: discordId },
    },
    select: {
      authenticatedAt: true,
      collectorId: true,
      collector: { select: { mergedIntoCollectorId: true } },
    },
  });
  if (!identity?.authenticatedAt || identity.collector.mergedIntoCollectorId)
    throw Error('PRIZE_IDENTITY');
  const existing = await tx.arcadeMawPilotWallet.findUnique({
    where: { ownerId: discordId },
  });
  const holder = existing ? isHolderWallet(existing) : true;
  if (holder && process.env.ARCADE_REAL_HOLDERS_ENABLED !== '1')
    throw Error('HOLDERS_PAUSED');
  const access = {
    collectorId: identity.collectorId,
    discordId,
    practiceId: holder ? p.ownerId : undefined,
  };
  const wallet =
    !existing && p.practice
      ? await ensureHolderWallet(tx, access, config, p.memberId)
      : await boundWallet(tx, access, config);
  if (
    !wallet ||
    wallet.memberId !== p.memberId ||
    (await pendingMawExchange(tx, discordId))
  )
    throw Error('PRIZE_WALLET_UNAVAILABLE');
  const units = wallet.units + p.units;
  const revision = wallet.revision + 1;
  if (units > 10_000_000_000n || revision > mawRevisionLimit)
    throw Error('PRIZE_LIMIT');
  // Preserve the payout already reserved by an unfinished run.
  const active =
    (await activeHigherRound(tx, discordId)) ??
    (await activeMinefieldRound(tx, discordId));
  const required = units + (active?.maxAwardUnits ?? 0n);
  if (required > 10_000_000_000n) throw Error('PRIZE_LIMIT');
  const backingUnits =
    required > wallet.backingUnits ? required : wallet.backingUnits;
  if (!arcadeTreasuryTopUpEnabled() && backingUnits > wallet.backingUnits)
    throw Error('RESERVE_PAUSED');
  if (!proof) throw new TreasuryBalanceRequired(wallet, true);
  if (
    proof.expires < Date.now() ||
    (await arcadeLiabilities(tx, wallet)).revision !== proof.revision
  )
    throw Error('TREASURY_CHANGED');
  await assertArcadeCoverage(
    tx,
    wallet,
    backingUnits - wallet.backingUnits,
    proof.atoms,
    holderReserveLimit(),
  );
  await tx.arcadeMawPilotWallet.update({
    where: { ownerId: discordId },
    data: { units, revision, backingUnits },
  });
  return revision;
}

function prizeKey({ resetAt, game, practice, ownerId }: ArcadeWeeklyPrize) {
  return { resetAt, game, practice, ownerId };
}
async function pay(p: ArcadeWeeklyPrize, proof?: Proof) {
  return db().$transaction(
    async (tx) => {
      const key = prizeKey(p);
      // Claim, wallet revision and receipt are committed together or all roll back.
      const claimed = await tx.arcadeWeeklyPrize.updateMany({
        where: { ...key, paidAt: null },
        data: { paidAt: new Date(), revision: 0 },
      });
      if (!claimed.count) return false;
      const revision = p.real
        ? await payReal(tx, p, proof)
        : await payPractice(tx, p);
      await tx.arcadeWeeklyPrize.update({
        where: { resetAt_game_practice_ownerId: key },
        data: { revision },
      });
      return true;
    },
    { timeout: 15000 },
  );
}

export async function runArcadePrizes() {
  await assertDeploymentBinding();
  const closed = await db().$transaction(closeWeek, { timeout: 30000 });
  if (closed) log('arcade.week_closed', closed);
  const pending = await db().arcadeWeeklyPrize.findMany({
    where: { paidAt: null, retryAt: { lte: new Date() } },
    orderBy: [{ retryAt: 'asc' }, { resetAt: 'asc' }],
    take: 50,
  });
  let paid = 0;
  let proof: Proof | undefined;
  for (const p of pending) {
    try {
      try {
        if (await pay(p, proof)) {
          paid++;
          if (proof && p.real) proof.revision++;
        }
      } catch (e) {
        if (!(e instanceof TreasuryBalanceRequired)) throw e;
        // No provider calls while holding treasury or wallet locks.
        const { revision } = await arcadeLiabilities(db(), e.wallet);
        proof = {
          revision,
          atoms: await readTreasuryBacking(e),
          expires: Date.now() + 15000,
        };
        if (await pay(p, proof)) {
          paid++;
          proof.revision++;
        }
      }
    } catch (e) {
      await db().arcadeWeeklyPrize.updateMany({
        where: { ...prizeKey(p), paidAt: null },
        data: { retryAt: new Date(Date.now() + 60000) },
      });
      log('arcade.prize_deferred', {
        game: p.game,
        real: p.real,
        code: errorCode(e),
      });
    }
  }
  const schedule = await db().arcadePrizeSchedule.findUniqueOrThrow({
    where: { id: 1 },
  });
  const next = await db().arcadeWeeklyPrize.findFirst({
    where: { paidAt: null },
    orderBy: { retryAt: 'asc' },
    select: { retryAt: true },
  });
  return {
    paid,
    reset: schedule.nextReset,
    wait: Math.max(
      1000,
      Math.min(
        300000,
        +schedule.nextReset + 10000 - Date.now(),
        next ? +next.retryAt - Date.now() : Infinity,
      ),
    ),
  };
}
