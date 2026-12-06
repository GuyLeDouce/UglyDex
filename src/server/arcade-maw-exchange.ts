import 'server-only';
import { z } from 'zod';
import { validateDripTransferReceipt } from '@/domain/arcade-economy-test';
import { dripBudget, dripHeaderSpacing } from '@/domain/charm';
import {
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
import {
  DRIP_BASE,
  exactDripMembers,
  parseDripJson,
  rateHeaders,
} from '@/integrations/drip';
import { readCapped, type ArcadeAccess } from './arcade-bridge';
import { db } from './db';
import { assertDeploymentBinding } from './deployment';
import { dripConfig, dripRead } from './drip-sync';
import { launchContext } from './launch';
import {
  boundWallet,
  lockMawWallet,
  MawPilotError,
  pendingMawExchange,
  pilotConfig,
} from './arcade-maw-pilot';

const reviewDelayMs = 5 * 60_000;
const maxBackingUnits = 10_000_000_000n;
const providerBalanceSchema = z.object({
  data: z.array(z.unknown()).length(2),
  meta: z.object({ totalPages: z.number().int().optional() }).optional(),
});

function exchangeKey() {
  return process.env.ARCADE_MAW_CHARM_EXCHANGE_ENABLED === '1' &&
    process.env.ARCADE_ECONOMY_TEST_ENABLED !== '1'
    ? process.env.ARCADE_ECONOMY_TEST_WRITE_API_KEY || null
    : null;
}

function receipt(operation: ArcadeMawExchange): MawExchangeReceipt {
  return {
    id: operation.id,
    direction: operation.direction,
    amount: operation.amount,
    status: operation.status,
    expiresAt: operation.expiresAt.toISOString(),
    reviewAt: operation.armedAt
      ? new Date(+operation.armedAt + reviewDelayMs).toISOString()
      : null,
  };
}

export async function mawExchangeView(
  access: ArcadeAccess,
): Promise<MawExchangeView | null> {
  const config = pilotConfig();
  if (!config) return null;
  const store = db();
  const wallet = await boundWallet(store, access, config);
  if (!wallet) return null;
  const [pending, latest] = await Promise.all([
    pendingMawExchange(store, access.discordId),
    store.arcadeMawExchange.findFirst({
      where: {
        ownerId: access.discordId,
        status: { in: ['CONFIRMED', 'REJECTED'] },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return {
    balanceUnits: Number(wallet.units),
    available: !!exchangeKey(),
    pending: pending ? receipt(pending) : null,
    latest: latest ? receipt(latest) : null,
  };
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

async function readBalances(wallet: ArcadeMawPilotWallet) {
  const ids = [wallet.memberId, wallet.treasuryMemberId];
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId(ids),
  );
  const body = providerBalanceSchema.parse(response.body);
  const [owner, treasury] = exactDripMembers(body.data, ids, wallet.currencyId);
  if (
    (body.meta?.totalPages ?? 1) > 1 ||
    owner.status !== 'RESOLVED' ||
    treasury.status !== 'RESOLVED' ||
    owner.balance === null ||
    treasury.balance === null ||
    owner.balance.startsWith('-') ||
    treasury.balance.startsWith('-')
  )
    throw new MawPilotError(409, 'DRIP could not verify both CHARM accounts.');
  return { owner: owner.balance, treasury: treasury.balance };
}

function atoms(balance: string) {
  const [whole, decimal = ''] = balance.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(decimal.padEnd(18, '0'));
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

async function getQuote(
  access: ArcadeAccess,
  command: Extract<MawExchangeCommand, { action: 'quote' }>,
) {
  const store = db();
  const wallet = await boundExchangeWallet(store, access);
  validateCapacity(wallet, command.direction, command.amount);
  if (await pendingMawExchange(store, access.discordId))
    throw new MawPilotError(409, 'Resolve the pending exchange first.');
  const balances = await readBalances(wallet);
  if (atoms(balances.treasury) < wallet.backingUnits * 10n ** 16n)
    throw new MawPilotError(
      409,
      'The DRIP treasury has less CHARM than the cabinet backing.',
    );
  if (
    command.direction === 'BUY' &&
    atoms(balances.owner) < BigInt(command.amount) * 10n ** 18n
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
      (await pendingMawExchange(tx, access.discordId))
    )
      throw new MawPilotError(409, 'The cabinet changed. Request a new quote.');
    const operation = await tx.arcadeMawExchange.create({
      data: {
        ownerId: access.discordId,
        direction: command.direction,
        amount: command.amount,
        revision: current.revision,
        release: launchContext().commit,
        ownerBefore: balances.owner,
        treasuryBefore: balances.treasury,
        expiresAt: new Date(Date.now() + 120_000),
      },
    });
    const state = await tx.dripSyncState.findUniqueOrThrow({
      where: { realmId: wallet.realmId },
    });
    return {
      operation: receipt(operation),
      retryAt: state.nextRequestAt.toISOString(),
    };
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
  proof:
    | { responseId: string; providerStatus: number }
    | { dashboardReceipt: string },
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
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    return {
      status: response.status,
      proof: null,
      rejected: [400, 401, 403, 404, 422, 429].includes(response.status),
    };
  }
  const raw = await readCapped(response, 65_536);
  return {
    status: response.status,
    proof: raw
      ? validateDripTransferReceipt(parseDripJson(raw), {
          sender,
          recipient,
          currency,
          amount,
        })
      : null,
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
    if (operation.status !== 'QUOTED') return { operation };
    if (
      +operation.expiresAt <= Date.now() ||
      operation.release !== launchContext().commit ||
      operation.revision !== wallet.revision
    )
      throw new MawPilotError(
        409,
        'This quote expired or the balance changed. Request a new quote.',
      );
    validateCapacity(wallet, operation.direction, operation.amount);
    if (await pendingMawExchange(tx, access.discordId))
      throw new MawPilotError(409, 'Resolve the pending exchange first.');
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
    const proof = sent.proof;
    if (proof)
      return await store.$transaction(async (tx) => {
        await lockMawWallet(tx, access.discordId);
        const current = await boundExchangeWallet(tx, access);
        return {
          operation: receipt(
            await commitExchange(tx, current, operation, {
              responseId: proof.responseId,
              providerStatus: sent.status,
            }),
          ),
        };
      });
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
  const review = await store.arcadeMawExchange.updateMany({
    where: { id, status: 'ARMED' },
    data: { status: 'REVIEW', providerStatus },
  });
  return {
    operation: receipt(
      review.count
        ? { ...operation, status: 'REVIEW' }
        : await store.arcadeMawExchange.findUniqueOrThrow({ where: { id } }),
    ),
  };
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
  const balances = await readBalances(wallet);
  const delta =
    BigInt(operation.amount) *
    10n ** 18n *
    (operation.direction === 'BUY' ? 1n : -1n);
  if (
    atoms(balances.owner) !== atoms(operation.ownerBefore) - delta ||
    atoms(balances.treasury) !== atoms(operation.treasuryBefore) + delta
  )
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

export async function applyMawExchange(
  access: ArcadeAccess,
  command: MawExchangeCommand,
) {
  await assertDeploymentBinding();
  if (command.action === 'reconcile')
    return reconcileExchange(
      access,
      command.id,
      command.transactionId.toLowerCase(),
    );
  const key = exchangeKey();
  if (!key) throw new MawPilotError(404, 'CHARM exchange unavailable.');
  if (command.action === 'confirm')
    return confirmExchange(access, command.id, key);
  return getQuote(access, command);
}
