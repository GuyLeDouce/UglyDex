import 'server-only';
import { setTimeout as delay } from 'node:timers/promises';
import {
  contradictsDripTransfer,
  validateDripTransferReceipt,
} from '@/domain/arcade-economy-test';
import { dripBudget, dripHeaderSpacing } from '@/domain/charm';
import {
  type ArcadeRealActivity,
  type MawExchangeCommand,
  type MawExchangeReceipt,
  type MawExchangeView,
} from '@/domain/arcade-maw-exchange';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import type {
  ArcadeMawExchange,
  ArcadeMawPilotWallet,
  Prisma,
} from '@/generated/prisma/client';
import { DRIP_BASE, parseDripJson, rateHeaders } from '@/integrations/drip';
import {
  arcadeCanUseRealCredits,
  readCapped,
  type ArcadeAccess,
} from './arcade-bridge';
import { db } from './db';
import { assertDeploymentBinding } from './deployment';
import { dripConfig } from './drip-sync';
import {
  arcadeLiabilities,
  charmAtoms,
  isHolderWallet,
  openTreasuryExchange,
  readArcadeBalances,
} from './arcade-treasury';
import { launchContext } from './launch';
import {
  activeHigherRound,
  activeMinefieldRound,
  activeQuizRun,
  boundWallet,
  holderWalletSetup,
  openHolderRealWallet,
  lockMawWallet,
  MawPilotError,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';

const reviewDelayMs = 5 * 60_000;
const maxBackingUnits = 10_000_000_000n;
function exchangeKey() {
  return process.env.ARCADE_MAW_CHARM_EXCHANGE_ENABLED === '1' &&
    process.env.ARCADE_ECONOMY_TEST_ENABLED !== '1'
    ? process.env.ARCADE_ECONOMY_TEST_WRITE_API_KEY || null
    : null;
}

function isLegacyReview(operation: ArcadeMawExchange) {
  return (
    operation.status === 'REVIEW' &&
    !operation.authorizedAt &&
    !!operation.armedAt
  );
}

function receipt(operation: ArcadeMawExchange): MawExchangeReceipt {
  return {
    id: operation.id,
    direction: operation.direction,
    amount: operation.amount,
    status: isLegacyReview(operation) ? 'ARMED' : operation.status,
  };
}

const activityLimit = 20;

async function recentRealActivity(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  wallet: ArcadeMawPilotWallet,
): Promise<ArcadeRealActivity[]> {
  const { ownerId } = wallet;
  const [rounds, quizzes, exchanges, deposit, minefield, higher] =
    await Promise.all([
      tx.arcadeMawPilotRound.findMany({
        where: { ownerId },
        orderBy: [{ createdAt: 'desc' }, { requestId: 'desc' }],
        take: activityLimit,
        select: {
          requestId: true,
          request: true,
          stakeUnits: true,
          awardUnits: true,
          createdAt: true,
        },
      }),
      tx.arcadeQuizRun.findMany({
        where: { ownerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: activityLimit,
        select: {
          id: true,
          stakeUnits: true,
          awardUnits: true,
          createdAt: true,
          closedAt: true,
        },
      }),
      tx.arcadeMawExchange.findMany({
        where: {
          ownerId,
          status: 'CONFIRMED',
          direction: { in: ['BUY', 'SELL'] },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: activityLimit,
        select: { id: true, direction: true, amount: true, createdAt: true },
      }),
      tx.operationalAudit.findFirst({
        where: {
          actor: 'collector:' + access.collectorId,
          action: 'MAW_PILOT_DEPOSIT_RECONCILED',
          detail: {
            path: ['fundingReference'],
            equals: wallet.fundingReference,
          },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, detail: true },
      }),
      tx.arcadeMinefieldRound.findMany({
        where: { ownerId, practice: false },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: activityLimit,
        select: {
          id: true,
          entryUnits: true,
          awardUnits: true,
          createdAt: true,
          closedAt: true,
        },
      }),
      tx.arcadeHigherRound.findMany({
        where: { ownerId, practice: false },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: activityLimit,
        select: {
          id: true,
          entryUnits: true,
          awardUnits: true,
          createdAt: true,
          closedAt: true,
        },
      }),
    ]);
  const activity: ArcadeRealActivity[] = [
    ...rounds.map((round) => ({
      id: 'maw-' + round.requestId,
      action:
        (round.request as { buyBonus?: boolean } | null)?.buyBonus === true
          ? 'Enter the Maw · Bonus buy'
          : 'Enter the Maw · Spin',
      debitUnits: Number(round.stakeUnits),
      creditUnits: Number(round.awardUnits),
      startedAt: round.createdAt.toISOString(),
    })),
    ...quizzes.map((round) => ({
      id: 'quiz-' + round.id,
      action: 'InSquigniation',
      debitUnits: Number(round.stakeUnits),
      creditUnits: Number(round.awardUnits),
      startedAt: round.createdAt.toISOString(),
      inProgress: round.closedAt === null,
    })),
    ...minefield.map((round) => ({
      id: 'mine-' + round.id,
      action: 'Squig Portal Hunt',
      debitUnits: Number(round.entryUnits),
      creditUnits: Number(round.awardUnits),
      startedAt: round.createdAt.toISOString(),
      inProgress: round.closedAt === null,
    })),
    ...higher.map((round) => ({
      id: 'higher-' + round.id,
      action: 'Higher or Uglier',
      debitUnits: Number(round.entryUnits),
      creditUnits: Number(round.awardUnits),
      startedAt: round.createdAt.toISOString(),
      inProgress: round.closedAt === null,
    })),
    ...exchanges.map((exchange) => ({
      id: 'exchange-' + exchange.id,
      action: exchange.direction === 'BUY' ? 'Bought credits' : 'Sold credits',
      debitUnits: exchange.direction === 'SELL' ? exchange.amount * 100 : 0,
      creditUnits: exchange.direction === 'BUY' ? exchange.amount * 100 : 0,
      startedAt: exchange.createdAt.toISOString(),
    })),
  ];
  if (deposit) {
    const creditedUnits = (deposit.detail as { creditedUnits?: unknown } | null)
      ?.creditedUnits;
    if (
      typeof creditedUnits === 'number' &&
      Number.isSafeInteger(creditedUnits) &&
      creditedUnits > 0
    )
      activity.push({
        id: 'initial-deposit',
        action: 'Initial CHARM deposit',
        debitUnits: 0,
        creditUnits: creditedUnits,
        startedAt: deposit.createdAt.toISOString(),
      });
  }
  return activity
    .sort(
      (left, right) =>
        right.startedAt.localeCompare(left.startedAt) ||
        right.id.localeCompare(left.id),
    )
    .slice(0, activityLimit);
}

export async function mawExchangeView(
  access: ArcadeAccess,
  includeCharmBalance = false,
): Promise<MawExchangeView | null> {
  const config = pilotConfig();
  if (!config || !arcadeCanUseRealCredits(access)) return null;
  const setup = await holderWalletSetup(access);
  const treasury = {
    realmId: config.realm,
    currencyId: config.currency,
    treasuryMemberId: config.treasury,
  };
  const result = await db().$transaction(
    async (tx) => {
      const wallet = await boundWallet(tx, access, config);
      const hold = await openTreasuryExchange(tx, treasury);
      const treasuryStatus: MawExchangeView['treasuryStatus'] =
        hold?.status === 'REVIEW' ? 'review' : hold ? 'settling' : 'ready';
      if (!wallet) {
        const hasWallet = await tx.arcadeMawPilotWallet.findUnique({
          where: { ownerId: access.discordId },
          select: { ownerId: true },
        });
        return setup && !hasWallet && access.practiceId !== 'withdrawal'
          ? {
              memberId: setup.member,
              view: {
                balanceUnits: 0,
                available: !!exchangeKey(),
                treasuryStatus,
                pending: null,
                latest: null,
                activity: [],
              },
            }
          : null;
      }
      const [pending, latest, activity] = await Promise.all([
        pendingMawExchange(tx, access.discordId),
        tx.arcadeMawExchange.findFirst({
          where: {
            ownerId: access.discordId,
            status: { in: ['CONFIRMED', 'REJECTED'] },
          },
          orderBy: { createdAt: 'desc' },
        }),
        recentRealActivity(tx, access, wallet),
      ]);
      return {
        memberId: wallet.memberId,
        view: {
          balanceUnits: Number(wallet.units),
          available: !!exchangeKey(),
          treasuryStatus,
          pending: pending ? receipt(pending) : null,
          latest: latest ? receipt(latest) : null,
          activity,
        },
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
  if (!result) return null;
  const { view, memberId } = result;
  if (
    includeCharmBalance &&
    view.available &&
    !view.pending &&
    view.treasuryStatus === 'ready' &&
    access.practiceId !== 'withdrawal'
  ) {
    const balances = await readArcadeBalances({ ...treasury, memberId });
    return { ...view, charmBalance: balances.owner };
  }
  return view;
}

async function boundExchangeWallet(
  store: Prisma.TransactionClient,
  access: ArcadeAccess,
) {
  const config = pilotConfig();
  const wallet = config && (await boundWallet(store, access, config));
  if (!wallet) throw new MawPilotError(404, 'CHARM exchange unavailable.');
  return wallet;
}

function validateCapacity(
  wallet: ArcadeMawPilotWallet,
  direction: string,
  amount: number,
) {
  const units = BigInt(amount) * 100n;
  if (wallet.revision >= mawRevisionLimit)
    throw new MawPilotError(409, 'The cabinet has reached its revision limit.');
  if (direction === 'SELL' && units > wallet.units)
    throw new MawPilotError(
      409,
      'Your arcade credit balance cannot cover this sale.',
    );
  if (direction === 'BUY' && wallet.backingUnits + units > maxBackingUnits)
    throw new MawPilotError(
      409,
      'This purchase exceeds the supported credit balance.',
    );
}

async function queueExchange(
  access: ArcadeAccess,
  command: Extract<MawExchangeCommand, { action: 'start' }>,
) {
  const store = db();
  const existing = await store.arcadeMawExchange.findFirst({
    where: {
      id: command.id,
      ownerId: access.discordId,
      authorizedAt: { not: null },
    },
  });
  if (existing) {
    if (
      existing.amount !== command.amount ||
      existing.direction !== command.direction
    )
      throw new MawPilotError(
        409,
        'This exchange ID already belongs to a different request.',
      );
    return { operation: receipt(existing) };
  }
  if (access.practiceId === 'withdrawal' && command.direction !== 'SELL')
    throw new MawPilotError(404, 'Credit purchases require Arcade access.');
  if (access.practiceId && command.direction === 'BUY')
    await openHolderRealWallet(access);
  const wallet = await boundExchangeWallet(store, access);
  validateCapacity(wallet, command.direction, command.amount);
  if (await pendingMawExchange(store, access.discordId))
    throw new MawPilotError(409, 'Resolve the pending exchange first.');
  const [quiz, minefield, higher, totals] = await Promise.all([
    activeQuizRun(store, access.discordId),
    activeMinefieldRound(store, access.discordId),
    activeHigherRound(store, access.discordId),
    arcadeLiabilities(store, wallet),
  ]);
  if (higher)
    throw new MawPilotError(
      409,
      'Finish Higher or Uglier before exchanging credits.',
    );
  if (minefield)
    throw new MawPilotError(
      409,
      'Finish your Squig Portal Hunt round before exchanging credits.',
    );
  if (quiz)
    throw new MawPilotError(
      409,
      'Finish your Real Credits quiz before exchanging credits.',
    );
  if (await openTreasuryExchange(store, wallet))
    throw new MawPilotError(
      409,
      'The treasury is settling another CHARM exchange. Try again shortly.',
    );
  const balances = await readArcadeBalances(wallet);
  if (charmAtoms(balances.treasury) < totals.backing * 10n ** 16n)
    throw new MawPilotError(
      409,
      'The DRIP treasury has less CHARM than the cabinet backing.',
    );
  if (
    command.direction === 'BUY' &&
    charmAtoms(balances.owner) < BigInt(command.amount) * 10n ** 18n
  )
    throw new MawPilotError(
      409,
      'Your linked DRIP account has insufficient CHARM.',
    );

  return store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const current = await boundExchangeWallet(tx, access);
    if (
      current.revision !== wallet.revision ||
      current.memberId !== wallet.memberId ||
      (await openTreasuryExchange(tx, current)) ||
      (await arcadeLiabilities(tx, current)).revision !== totals.revision ||
      (await pendingMawExchange(tx, access.discordId)) ||
      (await activeQuizRun(tx, access.discordId)) ||
      (await activeMinefieldRound(tx, access.discordId)) ||
      (await activeHigherRound(tx, access.discordId))
    )
      throw new MawPilotError(409, 'The cabinet changed. Request a new quote.');
    const operation = await tx.arcadeMawExchange.create({
      data: {
        id: command.id,
        ownerId: access.discordId,
        direction: command.direction,
        amount: command.amount,
        revision: current.revision,
        release: launchContext().commit,
        ownerBefore: balances.owner,
        treasuryBefore: balances.treasury,
        authorizedAt: new Date(),
        expiresAt: new Date(Date.now() + 120_000),
      },
    });
    return { operation: receipt(operation) };
  });
}

async function reserveProviderRequest(
  tx: Prisma.TransactionClient,
  realm: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'drip-budget:' + realm},0))`;
  const state = await tx.dripSyncState.findUniqueOrThrow({
    where: { realmId: realm },
  });
  const { DRIP_MAX_RPM: rpm } = dripConfig();
  const budget = dripBudget(state, new Date(), rpm);
  if (!budget.allowed) return state.nextRequestAt;
  await tx.dripSyncState.update({
    where: { realmId: realm },
    data: {
      month: budget.month,
      monthRequests: budget.monthRequests,
      nextRequestAt: budget.nextRequestAt,
      totalRequests: { increment: 1 },
    },
  });
  return null;
}

async function commitExchange(
  tx: Prisma.TransactionClient,
  wallet: ArcadeMawPilotWallet,
  operation: ArcadeMawExchange,
  proof: { dashboardReceipt?: string } = {},
) {
  if (operation.revision !== wallet.revision)
    throw new MawPilotError(
      409,
      'The wallet revision changed during this exchange.',
    );
  validateCapacity(wallet, operation.direction, operation.amount);
  const change =
    BigInt(operation.amount) * (operation.direction === 'BUY' ? 100n : -100n);
  await tx.arcadeMawPilotWallet.update({
    where: { ownerId: wallet.ownerId },
    data: {
      units: wallet.units + change,
      backingUnits: wallet.backingUnits + change,
      revision: wallet.revision + 1,
    },
  });
  return tx.arcadeMawExchange.update({
    where: { id: operation.id },
    data: { status: 'CONFIRMED', ...proof },
  });
}

async function sendTransfer(
  wallet: ArcadeMawPilotWallet,
  operation: ArcadeMawExchange,
  key: string,
) {
  const buy = operation.direction === 'BUY';
  const sender = buy ? wallet.memberId : wallet.treasuryMemberId;
  const recipient = buy ? wallet.treasuryMemberId : wallet.memberId;
  const currency = wallet.currencyId;
  const amount = operation.amount;
  const response = await fetch(
    DRIP_BASE +
      '/realms/' +
      wallet.realmId +
      '/members/' +
      sender +
      '/transfer',
    {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      method: 'PATCH',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        recipientId: recipient,
        currencyId: currency,
      }),
    },
  );
  const now = Date.now();
  const rate = rateHeaders(response.headers, now);
  const rpm = dripConfig().DRIP_MAX_RPM;
  const nextRequestAt = new Date(
    Math.max(
      now + dripHeaderSpacing(rate, rpm),
      rate.retryAt ?? 0,
      response.status === 429 ? now + 60_000 : 0,
      rate.remaining !== null && rate.remaining < 6
        ? (rate.resetAt ?? now + 60_000)
        : 0,
    ),
  );
  await db()
    .dripSyncState.updateMany({
      where: { realmId: wallet.realmId, nextRequestAt: { lt: nextRequestAt } },
      data: { nextRequestAt },
    })
    .catch(() => {});
  if (response.status !== 200 && response.status !== 201) {
    await response.body?.cancel().catch(() => {});
    return {
      status: response.status,
      proof: null,
      conflicting: false,
      rejected: [400, 401, 403, 404, 422, 429].includes(response.status),
    };
  }
  const raw = await readCapped(response, 65_536).catch(() => null);
  let body: unknown;
  try {
    body = raw ? parseDripJson(raw) : null;
  } catch {
    body = null;
  }
  const expected = { sender, recipient, currency, amount };
  return {
    status: response.status,
    proof: validateDripTransferReceipt(body, expected),
    conflicting: contradictsDripTransfer(body, expected),
    rejected: false,
  };
}

async function confirmExchange(access: ArcadeAccess, id: string, key: string) {
  const store = db();
  const start = await store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const wallet = await boundExchangeWallet(tx, access);
    const operation = await tx.arcadeMawExchange.findFirst({
      where: { id, ownerId: access.discordId },
    });
    if (!operation) throw new MawPilotError(404, 'Exchange not found.');
    if (operation.status !== 'QUOTED' || !operation.authorizedAt)
      return { operation };
    if (
      +operation.expiresAt <= Date.now() ||
      operation.release !== launchContext().commit ||
      operation.revision !== wallet.revision
    ) {
      return {
        operation: await tx.arcadeMawExchange.update({
          where: { id },
          data: { status: 'REJECTED' },
        }),
      };
    }
    validateCapacity(wallet, operation.direction, operation.amount);
    const retryAt = await reserveProviderRequest(tx, wallet.realmId);
    if (retryAt) return { operation, retryAt };
    const armed = await tx.arcadeMawExchange.update({
      where: { id },
      data: { status: 'ARMED', armedAt: new Date() },
    });
    return { operation: armed, wallet };
  });

  if (!start.wallet)
    return {
      operation: receipt(start.operation),
      retryAt: start.retryAt?.toISOString(),
    };
  const { wallet, operation } = start;
  let providerStatus: number | null = null;
  try {
    const latest = await boundExchangeWallet(store, access);
    if (
      exchangeKey() !== key ||
      latest.memberId !== wallet.memberId ||
      latest.revision !== wallet.revision ||
      +operation.expiresAt <= Date.now()
    ) {
      const rejected = await store.arcadeMawExchange.update({
        where: { id },
        data: { status: 'REJECTED' },
      });
      return { operation: receipt(rejected) };
    }
    // The durable arm is written before the one provider request. A retry can
    // read the saved state but can never perform this request a second time.
    const sent = await sendTransfer(wallet, operation, key);
    providerStatus = sent.status;
    if (sent.conflicting) {
      const reviewed = await store.arcadeMawExchange.update({
        where: { id, status: 'ARMED' },
        data: { status: 'REVIEW', providerStatus },
      });
      return { operation: receipt(reviewed) };
    }
    const proof = sent.proof;
    if (proof) {
      await store.arcadeMawExchange.updateMany({
        where: { id, status: 'ARMED' },
        data: { responseId: proof.responseId, providerStatus },
      });
    }
    if (sent.rejected) {
      const rejected = await store.arcadeMawExchange.update({
        where: { id },
        data: { status: 'REJECTED', providerStatus },
      });
      return { operation: receipt(rejected) };
    }
  } catch {
    // DRIP might have applied a request even when its response was lost.
  }
  // Even a complete provider receipt is followed by independent balance
  // verification. A lost response must never authorize a second transfer.
  await store.arcadeMawExchange.updateMany({
    where: { id, status: 'ARMED' },
    data: { providerStatus: providerStatus ?? 0 },
  });
  return {
    operation: receipt(
      await store.arcadeMawExchange.findUniqueOrThrow({ where: { id } }),
    ),
  };
}

function matchesBalanceChange(
  operation: ArcadeMawExchange,
  balances: Awaited<ReturnType<typeof readArcadeBalances>>,
) {
  const delta =
    BigInt(operation.amount) *
    10n ** 18n *
    (operation.direction === 'BUY' ? 1n : -1n);
  return (
    charmAtoms(balances.owner) === charmAtoms(operation.ownerBefore) - delta &&
    charmAtoms(balances.treasury) ===
      charmAtoms(operation.treasuryBefore) + delta
  );
}

async function verifyExchange(
  access: ArcadeAccess,
  operation: ArcadeMawExchange,
) {
  const store = db();
  const wallet = await boundExchangeWallet(store, access);
  const balances = await readArcadeBalances(wallet);
  const matches = matchesBalanceChange(operation, balances);
  const legacy = isLegacyReview(operation);
  if (!matches && !legacy) return false;
  return store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const saved = await tx.arcadeMawExchange.findUniqueOrThrow({
      where: { id: operation.id },
    });
    const legacyReview = isLegacyReview(saved);
    if (saved.status !== 'ARMED' && !legacyReview) return true;
    // A DRIP 201 acknowledges creation. For legacy acknowledgments with no
    // receipt, the exact independent debit and credit are still mandatory.
    if (
      isHolderWallet(wallet) &&
      (!matches || (!saved.responseId && saved.providerStatus !== 201))
    )
      return false;
    if (!matches) {
      // The earlier checkout already armed this transfer. Record that original
      // authorization after the migration's recheck, even if it still needs review.
      await tx.arcadeMawExchange.update({
        where: { id: saved.id },
        data: { authorizedAt: saved.armedAt },
      });
      return true;
    }
    const current = await boundExchangeWallet(tx, access);
    await commitExchange(tx, current, saved);
    return true;
  });
}

function waitForExchangeSlot(retryAt: string | undefined, deadline: number) {
  const ms = Math.max(
    1000,
    (retryAt ? Date.parse(retryAt) : Date.now() + 4000) - Date.now() + 150,
  );
  return Date.now() + ms < deadline
    ? delay(ms).then(() => true)
    : Promise.resolve(false);
}

const advancingOwners = new Set<string>();

export async function advanceMawExchange(access: ArcadeAccess) {
  if (advancingOwners.has(access.discordId)) return;
  advancingOwners.add(access.discordId);
  try {
    await assertDeploymentBinding();
    const deadline = Date.now() + 85_000;
    let mismatches = 0;
    while (Date.now() < deadline) {
      const pending = await pendingMawExchange(db(), access.discordId);
      if (!pending || (pending.status === 'REVIEW' && !isLegacyReview(pending)))
        return;
      if (pending.status === 'QUOTED') {
        const key = exchangeKey();
        if (!key) return;
        const result = await confirmExchange(access, pending.id, key);
        if (
          result.operation.status === 'QUOTED' &&
          !(await waitForExchangeSlot(result.retryAt, deadline))
        )
          return;
        continue;
      }
      // A different process might still be inside the provider call. If it
      // died after arming, only check balances once its network deadline passed.
      if (
        pending.providerStatus === null &&
        pending.armedAt &&
        Date.now() - +pending.armedAt < 20_000
      ) {
        if (
          !(await waitForExchangeSlot(
            new Date(+pending.armedAt + 20_000).toISOString(),
            deadline,
          ))
        )
          return;
        continue;
      }
      try {
        if (await verifyExchange(access, pending)) return;
        if (++mismatches === 3) {
          await db().arcadeMawExchange.updateMany({
            where: { id: pending.id, status: 'ARMED' },
            data: { status: 'REVIEW' },
          });
          return;
        }
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !/^DRIP_(?:BUDGET_WAIT|NETWORK|HTTP_(?:429|5\d\d))$/.test(
            error.message,
          )
        )
          return;
      }
      const wallet = await boundExchangeWallet(db(), access);
      const state = await db().dripSyncState.findUnique({
        where: { realmId: wallet.realmId },
      });
      if (
        !(await waitForExchangeSlot(
          state?.nextRequestAt.toISOString(),
          deadline,
        ))
      )
        return;
    }
  } catch {
    // An interrupted worker leaves a durable pending exchange for the next
    // status check. It can verify an armed transfer but cannot resend it.
  } finally {
    advancingOwners.delete(access.discordId);
  }
}

async function reconcileExchange(
  access: ArcadeAccess,
  id: string,
  transactionId: string,
) {
  const store = db();
  const wallet = await boundExchangeWallet(store, access);
  const operation = await store.arcadeMawExchange.findFirst({
    where: { id, ownerId: access.discordId },
  });
  if (!operation) throw new MawPilotError(404, 'Exchange not found.');
  if (operation.status === 'CONFIRMED')
    return { operation: receipt(operation) };
  if (
    !['ARMED', 'REVIEW'].includes(operation.status) ||
    !operation.armedAt ||
    Date.now() - +operation.armedAt < reviewDelayMs
  )
    throw new MawPilotError(
      409,
      'This exchange is not ready for manual review.',
    );
  if (wallet.fundingReference.endsWith(':' + transactionId))
    throw new MawPilotError(409, 'That DRIP receipt already funded the pilot.');
  const balances = await readArcadeBalances(wallet);
  if (!matchesBalanceChange(operation, balances))
    throw new MawPilotError(
      409,
      'The DRIP balances do not match this exchange. Leave it pending for review.',
    );
  return store.$transaction(async (tx) => {
    await lockMawWallet(tx, access.discordId);
    const current = await boundExchangeWallet(tx, access);
    const saved = await tx.arcadeMawExchange.findUniqueOrThrow({
      where: { id },
    });
    if (saved.status === 'CONFIRMED') return { operation: receipt(saved) };
    if (
      !['ARMED', 'REVIEW'].includes(saved.status) ||
      (await tx.arcadeMawExchange.findUnique({
        where: { dashboardReceipt: transactionId },
      }))
    )
      throw new MawPilotError(
        409,
        'That DRIP receipt cannot be used for this exchange.',
      );
    return {
      operation: receipt(
        await commitExchange(tx, current, saved, {
          dashboardReceipt: transactionId,
        }),
      ),
    };
  });
}

async function exchangeReviewAccess(access: ArcadeAccess, id: string) {
  if (access.practiceId)
    throw new MawPilotError(404, 'Exchange review unavailable.');
  const operation = await db().arcadeMawExchange.findUnique({
    where: { id },
    select: { ownerId: true, wallet: { select: { fundingReference: true } } },
  });
  if (!operation || operation.ownerId === access.discordId) return access;
  if (!isHolderWallet(operation.wallet))
    throw new MawPilotError(404, 'Exchange review unavailable.');
  const identity = await db().externalIdentity.findUnique({
    where: {
      provider_externalId: {
        provider: 'DISCORD',
        externalId: operation.ownerId,
      },
    },
    select: { collectorId: true, authenticatedAt: true },
  });
  if (!identity?.authenticatedAt)
    throw new MawPilotError(409, 'The holder account needs identity review.');
  return {
    discordId: operation.ownerId,
    collectorId: identity.collectorId,
    practiceId: 'operator-review',
  };
}

export async function applyMawExchange(
  access: ArcadeAccess,
  command: MawExchangeCommand,
) {
  await assertDeploymentBinding();
  if (command.action === 'reconcile') {
    return reconcileExchange(
      await exchangeReviewAccess(access, command.id),
      command.id,
      command.transactionId.toLowerCase(),
    );
  }
  const key = exchangeKey();
  if (!key) throw new MawPilotError(404, 'CHARM exchange unavailable.');
  const deadline = Date.now() + 35_000;
  while (true) {
    try {
      return await queueExchange(access, command);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'DRIP_BUDGET_WAIT')
        throw error;
      const wallet = await boundExchangeWallet(db(), access);
      const state = await db().dripSyncState.findUnique({
        where: { realmId: wallet.realmId },
      });
      if (
        !(await waitForExchangeSlot(
          state?.nextRequestAt.toISOString(),
          deadline,
        ))
      )
        throw error;
    }
  }
}
