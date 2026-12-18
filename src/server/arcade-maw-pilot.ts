import 'server-only';
import { z } from 'zod';
import {
  economyTestAmount,
  economyTestQuote,
  economyTestId,
} from '@/domain/arcade-economy-test';
import { exactDripMembers } from '@/integrations/drip';
import type { Prisma } from '@/generated/prisma/client';
import {
  mawRevisionLimit,
  type MawPilotRoundInput,
} from '@/domain/arcade-maw-pilot';
import { mawRound, roundCost, winCap } from '../../public/arcade/maw/engine.js';
import {
  arcadeCanUseRealCredits,
  holderReserveLimit,
  type ArcadeAccess,
} from './arcade-bridge';
import { db } from './db';
import { dripRead } from './drip-sync';
import { assertDeploymentBinding } from './deployment';
import { priorDripBindings } from './drip-alignment-revalidation';
import { launchContext } from './launch';
import {
  arcadeTreasuryTopUpEnabled,
  assertArcadeCoverage,
  arcadeLiabilities,
  openTreasuryExchange,
  isHolderWallet,
  MawPilotError,
  readTreasuryBacking,
  TreasuryBalanceRequired,
} from './arcade-treasury';

export { MawPilotError } from './arcade-treasury';

const memberId = /^[a-f0-9]{24}$/i;
export const verifiedSources = new Set([
  'VERIFIED_WALLET_LINK',
  'EXACT_DRIP_CREDENTIAL',
  'EXACT_DISCORD_CREDENTIAL',
]);

export function mawCharmEnabled() {
  return process.env.ARCADE_MAW_CHARM_PILOT_ENABLED === '1';
}

export function pilotConfig() {
  const realm = process.env.DRIP_REALM_ID ?? '';
  const currency = process.env.DRIP_REALM_POINT_ID ?? '';
  const treasury = process.env.ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID ?? '';
  const reserve = process.env.ARCADE_MAW_PILOT_RESERVE_CHARM ?? '';
  if (
    !mawCharmEnabled() ||
    ![realm, currency, treasury].every((id) => memberId.test(id)) ||
    !/^\d{1,8}$/.test(reserve) ||
    Number(reserve) < winCap * 5 ||
    Number(reserve) > 99_999_990
  )
    return null;
  return { realm, currency, treasury, reserveUnits: BigInt(reserve) * 100n };
}

type WalletStore = Pick<
  Prisma.TransactionClient,
  'arcadeMawPilotWallet' | 'collector' | 'dripIdentity' | 'dripSyncState'
>;

type PilotConfig = NonNullable<ReturnType<typeof pilotConfig>>;

async function memberBinding(
  store: WalletStore,
  access: ArcadeAccess,
  config: PilotConfig,
) {
  const [collector, identity, sync] = await Promise.all([
    store.collector.findUnique({
      where: { id: access.collectorId },
      select: { discordTrackingConsent: true },
    }),
    store.dripIdentity.findUnique({
      where: {
        realmId_collectorId: {
          realmId: config.realm,
          collectorId: access.collectorId,
        },
      },
      select: { status: true, source: true, dripMemberId: true },
    }),
    store.dripSyncState.findUnique({ where: { realmId: config.realm } }),
  ]);
  const commit = launchContext().commit;
  if (
    commit === 'unknown' ||
    sync?.alignmentCommit !== commit ||
    !priorDripBindings(sync, config)
  )
    return { issue: 'service' } as const;
  if (!collector?.discordTrackingConsent) return { issue: 'consent' } as const;
  if (
    identity?.status !== 'RESOLVED' ||
    !verifiedSources.has(identity.source) ||
    !identity.dripMemberId ||
    !memberId.test(identity.dripMemberId) ||
    identity.dripMemberId.toLowerCase() === config.treasury.toLowerCase()
  )
    return { issue: 'drip' } as const;
  return { member: identity.dripMemberId } as const;
}

async function boundMember(
  store: WalletStore,
  access: ArcadeAccess,
  config: PilotConfig,
) {
  return (await memberBinding(store, access, config)).member ?? null;
}

export async function cashierSetupIssue(access: ArcadeAccess) {
  if (!access.discordId) return 'discord';
  const config = pilotConfig();
  if (!config) return 'service';
  return (await memberBinding(db(), access, config)).issue ?? 'wallet';
}

export async function boundWallet(
  store: WalletStore,
  access: ArcadeAccess,
  config: PilotConfig,
) {
  if (!arcadeCanUseRealCredits(access)) return null;
  const wallet = await store.arcadeMawPilotWallet.findUnique({
    where: { ownerId: access.discordId },
  });
  if (
    !wallet ||
    wallet.realmId !== config.realm ||
    wallet.currencyId !== config.currency ||
    wallet.treasuryMemberId !== config.treasury ||
    (access.practiceId
      ? !isHolderWallet(wallet) || wallet.initialBackingUnits !== 0n
      : isHolderWallet(wallet) ||
        wallet.initialBackingUnits !==
          config.reserveUnits + BigInt(economyTestAmount) * 100n) ||
    wallet.memberId !== (await boundMember(store, access, config))
  )
    return null;
  return wallet;
}

export async function holderWalletSetup(access: ArcadeAccess) {
  if (!access.practiceId || !access.discordId) return null;
  const config = pilotConfig();
  if (!config) return null;
  const member = await boundMember(db(), access, config);
  return member ? { config, member } : null;
}

export async function openHolderRealWallet(access: ArcadeAccess) {
  const setup = await holderWalletSetup(access);
  if (!setup) return null;
  const { config, member } = setup;
  return db().$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    return ensureHolderWallet(tx, access, config, member);
  });
}

// The cashier and weekly awards must use exactly the same binding and lock.
export async function ensureHolderWallet(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  config: PilotConfig,
  member: string,
) {
  if (!access.practiceId || !access.discordId) return null;
  const prior = await tx.arcadeMawPilotWallet.findUnique({
    where: { ownerId: access.discordId },
  });
  if (prior) return boundWallet(tx, access, config);
  if (
    (await boundMember(tx, access, config)) !== member ||
    (await tx.arcadeMawPilotWallet.findFirst({
      where: {
        realmId: config.realm,
        currencyId: config.currency,
        memberId: member,
      },
      select: { ownerId: true },
    }))
  )
    return null;
  return tx.arcadeMawPilotWallet.create({
    data: {
      ownerId: access.discordId,
      realmId: config.realm,
      currencyId: config.currency,
      memberId: member,
      treasuryMemberId: config.treasury,
      units: 0n,
      backingUnits: 0n,
      initialBackingUnits: 0n,
      fundingReference: 'holder:' + access.discordId,
    },
  });
}

function snapshot(wallet: {
  units: bigint;
  backingUnits: bigint;
  revision: number;
}) {
  return {
    balanceUnits: Number(wallet.units),
    availableBackingUnits: Number(wallet.backingUnits - wallet.units),
    ...(arcadeTreasuryTopUpEnabled() && { treasuryTopUp: true }),
    revision: wallet.revision,
  };
}

export async function mawPilotView(access: ArcadeAccess) {
  const config = pilotConfig();
  if (!config) return null;
  const wallet = await boundWallet(db(), access, config);
  return wallet ? snapshot(wallet) : null;
}

const reviewSchema = z.object({
  transactionId: z.string().regex(economyTestId),
  source: z.literal('OWNER_REVIEWED_DRIP_DASHBOARD'),
  armedAt: z.string().datetime(),
  amount: z.literal(economyTestAmount),
  direction: z.literal('OWNER_TO_TREASURY'),
  senderMember: z.string().regex(economyTestId),
  recipientMember: z.string().regex(economyTestId),
  realm: z.string().regex(economyTestId),
  currency: z.string().regex(economyTestId),
});

function diagnosticSubject(config: PilotConfig) {
  return 'arcade-economy-test-v1:' + config.realm + ':' + config.currency;
}

async function reviewedDeposit(
  store: Pick<Prisma.TransactionClient, 'operationalAudit'>,
  access: ArcadeAccess,
  config: PilotConfig,
  member: string,
) {
  const rows = await store.operationalAudit.findMany({
    where: {
      subject: diagnosticSubject(config),
      action: {
        in: [
          'ECONOMY_TEST_ARM_OUT',
          'ECONOMY_TEST_ACK_OUT',
          'ECONOMY_TEST_ARM_RETURN',
          'ECONOMY_TEST_ACK_RETURN',
          'ECONOMY_TEST_DASHBOARD_REVIEW_OUT',
        ],
      },
    },
  });
  if (
    rows.length !== 2 ||
    rows.some((row) => row.actor !== 'collector:' + access.collectorId)
  )
    return null;
  const arm = rows.find((row) => row.action === 'ECONOMY_TEST_ARM_OUT');
  const quote = economyTestQuote.safeParse(arm?.detail);
  const review = reviewSchema.safeParse(
    rows.find((row) => row.action === 'ECONOMY_TEST_DASHBOARD_REVIEW_OUT')
      ?.detail,
  );
  if (!arm || !quote.success || !review.success) return null;
  const q = quote.data;
  const r = review.data;
  if (
    q.leg !== 'out' ||
    q.ownerDiscord !== access.discordId ||
    q.ownerMember !== member ||
    q.recipientMember !== config.treasury ||
    q.realm !== config.realm ||
    q.currency !== config.currency ||
    r.armedAt !== arm.createdAt.toISOString() ||
    r.senderMember !== member ||
    r.recipientMember !== config.treasury ||
    r.realm !== config.realm ||
    r.currency !== config.currency
  )
    return null;
  return (
    'drip:' +
    config.realm +
    ':' +
    config.currency +
    ':' +
    r.transactionId.toLowerCase()
  );
}

export async function canReconcileMawDeposit(access: ArcadeAccess) {
  if (access.practiceId) return false;
  const config = pilotConfig();
  if (!config) return false;
  const store = db();
  const member = await boundMember(store, access, config);
  return !!member && !!(await reviewedDeposit(store, access, config, member));
}

export async function reconcileMawDeposit(access: ArcadeAccess) {
  const config = pilotConfig();
  if (access.practiceId || !config)
    throw new MawPilotError(404, 'Deposit reconciliation unavailable.');
  await assertDeploymentBinding();
  const store = db();
  const existing = await boundWallet(store, access, config);
  if (existing) return snapshot(existing);
  const member = await boundMember(store, access, config);
  const fundingReference =
    member && (await reviewedDeposit(store, access, config, member));
  if (!member || !fundingReference)
    throw new MawPilotError(
      409,
      'The original 10 CHARM receipt could not be matched.',
    );

  const units = BigInt(economyTestAmount) * 100n;
  const backingUnits = units + config.reserveUnits;
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId([member, config.treasury]),
  );
  const body = z
    .object({
      data: z.array(z.unknown()).length(2),
      meta: z.object({ totalPages: z.number().int().optional() }).optional(),
    })
    .parse(response.body);
  const [owner, treasury] = exactDripMembers(
    body.data,
    [member, config.treasury],
    config.currency,
  );
  if (
    (body.meta?.totalPages ?? 1) > 1 ||
    owner.status !== 'RESOLVED' ||
    owner.balance === null ||
    treasury.status !== 'RESOLVED' ||
    !treasury.balance ||
    BigInt(treasury.balance.split('.')[0]) * 100n < backingUnits
  )
    throw new MawPilotError(
      409,
      'DRIP could not verify enough CHARM in the CHARM treasury for the deposit and reserve.',
    );

  return store.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${diagnosticSubject(config)},0))`;
    await lockMawWallet(tx, access.discordId);
    const current = await boundWallet(tx, access, config);
    if (current) return snapshot(current);
    if (
      (await boundMember(tx, access, config)) !== member ||
      (await reviewedDeposit(tx, access, config, member)) !== fundingReference
    )
      throw new MawPilotError(
        409,
        'The deposit evidence changed during reconciliation.',
      );
    const channel = {
      realmId: config.realm,
      currencyId: config.currency,
      treasuryMemberId: config.treasury,
    };
    const liabilities = await arcadeLiabilities(tx, channel);
    if (
      (await openTreasuryExchange(tx, channel)) ||
      BigInt(treasury.balance!.split('.')[0]) * 100n <
        liabilities.backing + backingUnits
    )
      throw new MawPilotError(
        409,
        'The treasury cannot cover the pilot reserve.',
      );
    const wallet = await tx.arcadeMawPilotWallet.create({
      data: {
        ownerId: access.discordId,
        realmId: config.realm,
        currencyId: config.currency,
        memberId: member,
        treasuryMemberId: config.treasury,
        fundingReference,
        units,
        backingUnits,
        initialBackingUnits: backingUnits,
      },
    });
    await tx.operationalAudit.create({
      data: {
        actor: 'collector:' + access.collectorId,
        subject: diagnosticSubject(config),
        action: 'MAW_PILOT_DEPOSIT_RECONCILED',
        detail: {
          fundingReference,
          creditedUnits: Number(units),
          backingUnits: Number(backingUnits),
          reserveUnits: Number(config.reserveUnits),
        },
      },
    });
    return snapshot(wallet);
  });
}

export async function lockMawWallet(
  tx: Prisma.TransactionClient,
  ownerId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('arcade-charm-treasury',0))`;
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'arcade-maw-pilot:' + ownerId},0))`;
}

export function pendingMawExchange(
  store: Pick<Prisma.TransactionClient, 'arcadeMawExchange'>,
  ownerId: string,
) {
  return store.arcadeMawExchange.findFirst({
    where: {
      ownerId,
      OR: [
        { status: { in: ['ARMED', 'REVIEW'] } },
        { status: 'QUOTED', authorizedAt: { not: null } },
      ],
    },
  });
}

export function activeQuizRun(
  store: Pick<Prisma.TransactionClient, 'arcadeQuizRun'>,
  ownerId: string,
) {
  return store.arcadeQuizRun.findFirst({ where: { ownerId, closedAt: null } });
}

export function activeMinefieldRound(
  store: Pick<Prisma.TransactionClient, 'arcadeMinefieldRound'>,
  ownerId: string,
  practice = false,
) {
  return store.arcadeMinefieldRound.findFirst({
    where: { ownerId, practice, closedAt: null },
  });
}

export function activeHigherRound(
  store: Pick<Prisma.TransactionClient, 'arcadeHigherRound'>,
  ownerId: string,
  practice = false,
) {
  return store.arcadeHigherRound.findFirst({
    where: { ownerId, practice, closedAt: null },
  });
}

export async function settleMawPilotRound(
  access: ArcadeAccess,
  input: MawPilotRoundInput,
) {
  const config = pilotConfig();
  if (!config) throw new MawPilotError(404, 'Real Credits are unavailable.');
  await assertDeploymentBinding();
  const store = db();
  const settle = (treasuryAtoms?: bigint) =>
    store.$transaction(async (tx) => {
      await lockMawWallet(tx, access.discordId);
      const wallet = await boundWallet(tx, access, config);
      if (!wallet)
        throw new MawPilotError(404, 'Real Credits are unavailable.');

      const previous = await tx.arcadeMawPilotRound.findUnique({
        where: {
          ownerId_requestId: {
            ownerId: access.discordId,
            requestId: input.requestId,
          },
        },
      });
      if (previous) {
        const request = previous.request as Record<string, unknown>;
        if (
          Object.entries(input).some(([key, value]) => request[key] !== value)
        )
          throw new MawPilotError(409, 'Round request already used.');
        return previous.response;
      }

      if (
        input.revision !== wallet.revision ||
        wallet.revision >= mawRevisionLimit
      )
        throw new MawPilotError(
          409,
          'CHARM credit balance changed. Reload the cabinet.',
        );
      if (await pendingMawExchange(tx, access.discordId))
        throw new MawPilotError(
          409,
          'A CHARM exchange is awaiting confirmation.',
        );
      if (await activeMinefieldRound(tx, access.discordId))
        throw new MawPilotError(
          409,
          'Finish your Squig Portal Hunt round first.',
        );
      if (await activeHigherRound(tx, access.discordId))
        throw new MawPilotError(
          409,
          'Finish your Higher or Uglier round first.',
        );
      const stake = BigInt(roundCost(input.bet, input));
      if (wallet.units < stake)
        throw new MawPilotError(409, 'Insufficient CHARM-backed credits.');
      const maximumAward = BigInt(winCap * input.bet * 100);
      const required = wallet.units - stake + maximumAward;
      let backingUnits = wallet.backingUnits;
      if (required > backingUnits) {
        if (!arcadeTreasuryTopUpEnabled() || required > 10_000_000_000n)
          throw new MawPilotError(
            409,
            'The CHARM payout reserve cannot cover this bet.',
          );
        if (treasuryAtoms === undefined)
          throw new TreasuryBalanceRequired(wallet, true);
        await assertArcadeCoverage(
          tx,
          wallet,
          required - backingUnits,
          treasuryAtoms,
          holderReserveLimit(),
        );
        backingUnits = required;
      }

      const round = mawRound(undefined, input);
      const award = BigInt(Math.round(round.total * 100) * input.bet);
      const units = wallet.units - stake + award;
      const revision = wallet.revision + 1;
      const response = {
        round,
        stakeUnits: Number(stake),
        awardUnits: Number(award),
        ...snapshot({ units, backingUnits, revision }),
      };
      await tx.arcadeMawPilotWallet.update({
        where: { ownerId: access.discordId },
        data: { units, backingUnits, revision },
      });
      await tx.arcadeMawPilotRound.create({
        data: {
          ownerId: access.discordId,
          requestId: input.requestId,
          revision,
          request: input,
          response: JSON.parse(
            JSON.stringify(response),
          ) as Prisma.InputJsonValue,
          stakeUnits: stake,
          awardUnits: award,
          balanceUnits: units,
        },
      });
      return response;
    });
  try {
    return await settle();
  } catch (error) {
    if (!(error instanceof TreasuryBalanceRequired)) throw error;
    return settle(await readTreasuryBacking(error));
  }
}
