import { marketOpen } from '@/domain/market-launch';
import 'server-only';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { z } from 'zod';
import { adminActor } from './admin';
import { authHash, currentSession } from './auth';
import { currentSquigHolder } from './holder-access';
import { db } from './db';

const viewerFor = cache(async (shopping: boolean) => {
  if (process.env.CHARM_CLAIM_PORTAL_ENABLED !== '1') return null;
  const session = await currentSession();
  if (!session) return null;
  const admin =
    session.authMethod === 'DISCORD_OAUTH' &&
    (await adminActor()) === `collector:${session.collectorId}`;
  if (
    !shopping &&
    !admin &&
    (process.env.CHARM_CLAIM_HOLDERS_ENABLED !== '1' ||
      (await currentSquigHolder())?.collectorId !== session.collectorId)
  )
    return null;

  const profile = await db().collector.findUnique({
    where: { id: session.collectorId },
    select: {
      id: true,
      displayName: true,
      avatar: true,
      discordTrackingConsent: true,
      identities: {
        where: { provider: 'DISCORD', authenticatedAt: { not: null } },
        select: { externalId: true, username: true },
      },
    },
  });
  if (!profile) return null;
  const { identities, ...viewer } = profile;
  const identity = identities.length === 1 ? identities[0] : null;
  const discord =
    identity &&
    session.authMethod === 'DISCORD_OAUTH' &&
    (admin ||
      session.credentialFingerprint ===
        authHash(`DISCORD_OAUTH:${identity.externalId}`))
      ? identity
      : null;
  return admin && !discord ? null : { ...viewer, admin, discord };
});

export const claimPortalViewer = () => viewerFor(false);
export async function shopper() {
  if (!marketOpen()) return null;
  const viewer = await viewerFor(true);
  return viewer?.discord && viewer.discordTrackingConsent
    ? { ...viewer, discord: viewer.discord }
    : null;
}
export const claimPortalActor = cache(async () => {
  const viewer = await claimPortalViewer();
  return viewer?.discord ? { ...viewer, discord: viewer.discord } : null;
});

const nftSchema = z.object({
  chain: z.string().min(1).max(32),
  collectionName: z.string().max(160),
  contractAddress: z.string().regex(/^0x[a-f0-9]{40}$/),
  tokenId: z.string().regex(/^\d{1,78}$/),
  unitValue: z.number().positive(),
  elapsedMs: z.number().nonnegative(),
  claimableAmount: z.number().nonnegative(),
  rewardStartAt: z.string().datetime(),
  lastClaimedAt: z.string().datetime().nullable(),
});

const quoteSchema = z
  .object({
    quotedAt: z.string().datetime(),
    walletCount: z.number().int().nonnegative(),
    payoutConfigured: z.boolean(),
    dailyRate: z.number().nonnegative(),
    webClaimsEnabled: z.boolean(),
    confirmation: z
      .string()
      .regex(/^\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/)
      .nullable(),
    payoutType: z.enum(['per_nft', 'per_up']),
    payoutAmount: z.number().nonnegative(),
    pointsLabel: z.string().max(100),
    totalNfts: z.number().int().nonnegative(),
    totalUnits: z.number().nonnegative(),
    baseAmount: z.number().int().nonnegative(),
    unverifiedPenaltyAmount: z.number().int().nonnegative(),
    claimableAmount: z.number().int().nonnegative(),
    partialScoring: z.boolean(),
    collections: z
      .array(
        z.object({
          key: z.string(),
          name: z.string().max(160),
          count: z.number().int().positive(),
          units: z.number().nonnegative(),
          dailyRate: z.number().nonnegative(),
          accrued: z.number().nonnegative(),
        }),
      )
      .max(7500),
    nfts: z.array(nftSchema).max(7500),
    history: z
      .array(
        z.object({
          id: z.string().regex(/^\d+$/),
          amount: z.string().regex(/^\d+(\.\d+)?$/),
          nftCount: z.number().int().nonnegative(),
          date: z.string().datetime(),
          source: z.enum(['discord', 'uglydex']).nullable(),
          receipt: z
            .string()
            .regex(/^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/)
            .nullable(),
        }),
      )
      .max(50),
    hasOlderHistory: z.boolean(),
  })
  .refine((value) => value.nfts.length === value.totalNfts);

export const claimOperationInput = z
  .object({
    requestId: z.string().uuid(),
    confirmed: z
      .string()
      .regex(/^\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

const operationSchema = z
  .object({
    status: z.enum([
      'disabled',
      'connection_required',
      'invalid',
      'refresh',
      'unavailable',
      'empty',
      'conflict',
      'reserved',
      'processing',
      'reconciliation',
      'paid',
      'completed',
      'failed',
    ]),
    id: z.string().uuid().optional(),
    amount: z.number().int().positive().optional(),
    nftCount: z.number().int().positive().optional(),
    date: z.string().datetime().optional(),
  })
  .nullable();

async function callClaimPortal(
  actor: NonNullable<Awaited<ReturnType<typeof claimPortalActor>>> | null,
  action:
    | 'quote'
    | 'execute'
    | 'status'
    | 'miracle'
    | 'miracleStatus'
    | 'store'
    | 'browse'
    | 'shelf'
    | 'inventory'
    | 'buy',
  options?:
    | z.infer<typeof claimOperationInput>
    | { historyBefore: string }
    | InventoryCommand
    | MarketPurchase,
) {
  const url = new URL(process.env.CHARM_CLAIM_INTERNAL_URL ?? '');
  const secret = process.env.CHARM_CLAIM_SHARED_SECRET ?? '';
  if (
    url.protocol !== 'http:' ||
    url.hostname !== 'uglybot.railway.internal' ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    secret.length < 32
  )
    throw new Error('CLAIM_PORTAL_UNAVAILABLE');

  if (!actor && action !== 'browse') throw Error('Unavailable');
  const path = `/internal/claims/${action}`;
  const body = JSON.stringify({
    discordId: actor?.discord.externalId ?? 'guest',
    ...options,
  });
  const timestamp = String(Date.now());
  const nonce = randomBytes(24).toString('hex');
  const hash = createHash('sha256').update(body).digest('hex');
  const signature = createHmac('sha256', secret)
    .update(
      ['uglybot-claim-v1', 'POST', path, timestamp, nonce, hash].join('\n'),
    )
    .digest('hex');
  const response = await fetch(new URL(path, url), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-claim-timestamp': timestamp,
      'x-claim-nonce': nonce,
      'x-claim-signature': signature,
    },
    body,
    cache: 'no-store',
    redirect: 'error',
    // Ownership and trait lookups can take longer for large collections.
    signal: AbortSignal.timeout(action === 'status' ? 15_000 : 60_000),
  });
  if (!response.ok || !response.body) {
    console.warn(
      'Claim portal upstream rejected request',
      action,
      response.status,
    );
    throw new Error('CLAIM_PORTAL_UNAVAILABLE');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 2 * 1024 * 1024) throw new Error('CLAIM_PORTAL_UNAVAILABLE');
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export async function claimPortalQuote(historyBefore?: string) {
  const actor = await claimPortalActor();
  if (!actor?.discordTrackingConsent) return null;
  const quote = quoteSchema.safeParse(
    await callClaimPortal(
      actor,
      'quote',
      historyBefore ? { historyBefore } : undefined,
    ),
  );
  if (!quote.success) {
    console.warn(
      'Claim portal quote response failed validation',
      quote.error.issues.slice(0, 4).map((issue) => issue.path.join('.')),
    );
    throw new Error('CLAIM_PORTAL_UNAVAILABLE');
  }
  return quote.data;
}

export async function claimPortalOperation(
  actor: NonNullable<Awaited<ReturnType<typeof claimPortalActor>>>,
  action: 'execute' | 'status',
  options: z.infer<typeof claimOperationInput>,
) {
  return operationSchema.parse(await callClaimPortal(actor, action, options));
}

export const miracleEnd = Date.parse('2027-01-01T13:23:27Z');

export async function christmasGift(action: 'miracle' | 'miracleStatus') {
  if (Date.now() >= miracleEnd) return 'expired';
  try {
    const actor = await claimPortalActor();
    if (!actor?.discordTrackingConsent) return 'connect';
    const requestId = createHash('sha256')
      .update('christmas2026:' + actor.id)
      .digest('hex');
    return z
      .union([
        z.enum(['ready', 'paid', 'pending', 'connect', 'expired', 'retry']),
        z.object({ before: z.number(), after: z.number() }),
      ])
      .parse(await callClaimPortal(actor, action, { requestId }));
  } catch {
    return 'retry';
  }
}

const listingKey = z.string().regex(/^nft[1-9]\d{0,18}v[1-9]\d{0,9}$/);
export const inventoryInput = z.union([
  z.object({ action: z.enum(['read', 'sync']) }).strict(),
  z
    .object({
      action: z.literal('edit'),
      key: listingKey,
      price: z.number().int().min(1).max(2147483647),
      publish: z.boolean(),
    })
    .strict(),
]);
type InventoryCommand = z.infer<typeof inventoryInput>;
export async function walletInventory(
  actor: NonNullable<Awaited<ReturnType<typeof claimPortalActor>>>,
  command: InventoryCommand,
) {
  if (!actor.admin || !actor.discordTrackingConsent) throw Error('Unavailable');
  const snapshot = z
    .object({
      wallet: z.literal('0x511cacd02bfa82807655c8f178125e2bea217991'),
      message: z.string(),
      refreshed: z.string().nullable(),
      items: z.array(
        z.object({
          key: listingKey,
          contract: z.string().regex(/^0x[a-f0-9]{40}$/),
          token: z.string().regex(/^\d+$/),
          collection: z.string(),
          name: z.string(),
          state: z.string(),
          price: z.number().nullable(),
          quantity: z.string(),
          standard: z.string(),
          image: z.string().nullable(),
        }),
      ),
    })
    .parse(await callClaimPortal(actor, 'inventory', command));
  const { valuation } = await import('@/app/admin/marketplace/values/model');
  const { SQUIGS_CONTRACT } = await import('@/domain/validation');
  const { rows, source } = await valuation(
    process.env.ADMIN_TRAIT_MODEL_B ?? '',
  );
  const values = new Map(rows.map((row) => [String(row.id), row]));
  return {
    ...snapshot,
    source,
    items: snapshot.items.map((item) => {
      const row =
        item.contract === SQUIGS_CONTRACT ? values.get(item.token) : undefined;
      return {
        ...item,
        value: row?.total ?? null,
        subtotal: row?.subtotal ?? null,
        bonus: row?.bonus ?? 0,
        qualifying: row?.qualifying ?? 0,
        parts: row?.parts ?? [],
      };
    }),
  };
}
export type InventorySnapshot = Awaited<ReturnType<typeof walletInventory>>;
export const marketInput = z
  .object({
    item: z.union([listingKey, z.literal('custom')]),
    wallet: z.string().regex(/^0x[a-f0-9]{40}$/),
    price: z.number().int().positive(),
    requestId: z.string().uuid(),
  })
  .strict()
  .refine((v) => v.item !== 'custom' || v.price === 1000000);
type MarketPurchase = z.infer<typeof marketInput>;

export async function marketRequest(
  actor: NonNullable<Awaited<ReturnType<typeof claimPortalActor>>>,
  purchase?: MarketPurchase,
) {
  if ((!actor.admin && !marketOpen()) || !actor.discordTrackingConsent)
    throw new Error('Unavailable');
  const links = await db().collectorWallet.findMany({
    where: {
      collectorId: actor.id,
      chainId: 1,
      status: 'ACTIVE',
      revokedAt: null,
    },
    select: { walletAddress: true },
    orderBy: { isPrimary: 'desc' },
  });
  const wallets = links
    .map((row) => row.walletAddress.toLowerCase())
    .filter((address) => /^0x[a-f0-9]{40}$/.test(address));
  if (purchase) {
    if (!wallets.includes(purchase.wallet))
      return { message: 'Wallet no longer linked. Refresh before buying.' };
    return z
      .object({ message: z.string() })
      .parse(await callClaimPortal(actor, 'buy', purchase));
  }
  return parseShelf(await callClaimPortal(actor, 'shelf'), wallets, false);
}
let guestStock:
  { until: number; pending: ReturnType<typeof parseShelf> } | undefined;
export async function browse() {
  if (!marketOpen()) throw Error('Unavailable');
  if (!guestStock || Date.now() >= guestStock.until) {
    const pending = callClaimPortal(null, 'browse').then((stock) =>
      parseShelf(stock, [], true),
    );
    guestStock = { until: Date.now() + 5000, pending };
    pending.catch(() => {
      if (guestStock?.pending === pending) guestStock = undefined;
    });
  }
  return guestStock.pending;
}
async function parseShelf(shelf: unknown, wallets: string[], guest: boolean) {
  const snapshot = z
    .object({
      items: z.array(
        z.object({
          key: listingKey,
          contract: z.string(),
          token: z.string(),
          collection: z.string(),
          name: z.string(),
          price: z.number(),
          cap: z.number(),
          remaining: z.number(),
          image: z.string().nullable(),
        }),
      ),
      custom: z.unknown(),
      balance: z.number().nullable().default(null),
      orders: z
        .array(
          z.object({
            id: z.string(),
            name: z.string(),
            price: z.number(),
            wallet: z.string(),
            status: z.string(),
            date: z.string(),
            thread: z.string().nullable(),
            reward: z.string().nullable(),
            image: z.string().nullable(),
          }),
        )
        .default([]),
    })
    .parse(shelf);
  const { default: catalog } = await import('../../data/squigs.json');
  const { SQUIGS_CONTRACT } = await import('@/domain/validation');
  const tokens = new Map(catalog.records.map((t) => [String(t.tokenId), t]));
  const items = snapshot.items.map((item) => {
    const t =
      item.contract.toLowerCase() === SQUIGS_CONTRACT
        ? tokens.get(item.token)
        : undefined;
    const traits = t
      ? Object.entries(t.traits)
          .filter(([, value]) => value.trim() && value !== 'None')
          .map(([key, value]) => ({ key, value: value.trim() }))
      : [];
    return { ...item, traits };
  });
  const slot = z.object({
    key: z.literal('custom'),
    price: z.literal(1000000),
    remaining: z.number().int().nonnegative(),
    cap: z.number().int().positive(),
  });
  const custom = slot.safeParse(snapshot.custom).data;
  return {
    guest,
    orders: guest ? [] : snapshot.orders,
    balance: guest ? null : snapshot.balance,
    items,
    wallets,
    custom: custom ? { ...custom, name: 'Custom Squig' } : null,
  };
}
export type MarketSnapshot = Extract<
  Awaited<ReturnType<typeof marketRequest>>,
  { wallets: string[] }
>;
