import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { adminActor } from './admin';
import { authHash, currentSession } from './auth';
import { db } from './db';
import { readEnv } from './env';
import { configuredAdminOwner } from '@/domain/admin-profiles';
import {
  ARCADE_CONTRACT_VERSION,
  ARCADE_ISSUER,
  ARCADE_REQUEST_LIMIT,
  ARCADE_RESPONSE_LIMIT,
  ARCADE_TOKEN_MAX_TTL_SECONDS,
  arcadeOperations,
  bodyHash,
  signArcadeToken,
  type ArcadeOperation,
} from '@/domain/arcade-contract';
import { arcadeConfig } from './arcade-config';
import { currentSquigHolder } from './holder-access';

export type ArcadeAccess = {
  collectorId: string;
  discordId: string;
  practiceId?: string;
  discordOnly?: boolean;
};

export const arcadePracticeOwner = (access: ArcadeAccess) =>
  access.practiceId ?? access.discordId;

export const arcadeCanUseRealCredits = (access: ArcadeAccess) =>
  !access.practiceId || !!access.discordId;

export function holderReserveLimit() {
  const cap = process.env.ARCADE_HOLDER_RESERVE_CHARM ?? '';
  return /^\d{1,8}$/.test(cap) && BigInt(cap) > 0n ? BigInt(cap) * 100n : null;
}

/**
 * Re-verified on EVERY call: server-side admin owner session, then the current
 * collector's authenticated Discord identity. Never derived from headers,
 * request bodies or public collector discovery.
 */
export async function arcadeAdminAccess(): Promise<ArcadeAccess | null> {
  const actor = await adminActor();
  if (!actor?.startsWith('collector:')) return null;
  const session = await currentSession();
  if (!session || actor !== `collector:${session.collectorId}`) return null;
  const env = readEnv();
  const owner = configuredAdminOwner(
    env.ADMIN_OWNER_DISCORD_ID,
    env.ADMIN_DISCORD_IDS,
  );
  if (!owner) return null;
  const identity = await db().externalIdentity.findFirst({
    where: {
      collectorId: session.collectorId,
      provider: 'DISCORD',
      externalId: owner,
      authenticatedAt: { not: null },
    },
    select: { externalId: true },
  });
  return identity
    ? { collectorId: session.collectorId, discordId: identity.externalId }
    : null;
}

export async function arcadeAccess(): Promise<ArcadeAccess | null> {
  const admin = await arcadeAdminAccess();
  if (admin || process.env.ARCADE_HOLDERS_ENABLED !== '1') return admin;
  const holder = await currentSquigHolder();
  // A verified Discord player without a holding gets only their own
  // Practice key. Never pass a Discord wallet ID to the Real Credits APIs.
  const player = holder ?? (await currentSession());
  if (!player || (!holder && !(await verifiedArcadeDiscord(player))))
    return null;
  // The w prefix keeps collector-scoped Practice keys separate from Discord IDs.
  const key = createHash('sha256')
    .update(player.collectorId)
    .digest('base64url');
  const discordId =
    holder &&
    process.env.ARCADE_REAL_HOLDERS_ENABLED === '1' &&
    holderReserveLimit() !== null
      ? await verifiedArcadeDiscord(holder)
      : '';
  return {
    collectorId: player.collectorId,
    ...(!holder && { discordOnly: true }),
    discordId,
    practiceId: 'w' + key.slice(0, 19),
  };
}

async function verifiedArcadeDiscord(
  session: NonNullable<Awaited<ReturnType<typeof currentSession>>>,
) {
  if (session.authMethod !== 'DISCORD_OAUTH') return '';
  const identities = await db().externalIdentity.findMany({
    where: {
      collectorId: session.collectorId,
      collector: { mergedIntoCollectorId: null },
      provider: 'DISCORD',
      authenticatedAt: { not: null },
    },
    select: { externalId: true },
    take: 2,
  });
  const identity = identities.length === 1 ? identities[0].externalId : '';
  return /^\d{17,20}$/.test(identity) &&
    session.credentialFingerprint === authHash('DISCORD_OAUTH:' + identity)
    ? identity
    : '';
}

/** A former holder can recover a funded wallet without opening the Arcade. */
export async function arcadeWithdrawalAccess(): Promise<ArcadeAccess | null> {
  const session = await currentSession();
  if (!session) return null;
  const discordId = await verifiedArcadeDiscord(session);
  if (!discordId) return null;
  const wallet = await db().arcadeMawPilotWallet.findUnique({
    where: { ownerId: discordId },
    select: { fundingReference: true },
  });
  return wallet?.fundingReference === 'holder:' + discordId
    ? { collectorId: session.collectorId, discordId, practiceId: 'withdrawal' }
    : null;
}

/** Streams the body and aborts as soon as the UTF-8 byte cap is exceeded. */
export async function readCapped(res: Response, limit: number) {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}

export type ArcadeResult =
  | { ok: true; data: unknown }
  | {
      ok: false;
      reason: 'unavailable' | 'rejected' | 'invalid';
      status: number;
    };

export function arcadeConfigured() {
  return !!arcadeConfig();
}

/** Calls one allowlisted operation on the fixed Arcade origin. Fails closed. */
export async function callArcade(
  access: ArcadeAccess,
  op: ArcadeOperation,
  body?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<ArcadeResult> {
  if (access.practiceId) return { ok: false, reason: 'rejected', status: 403 };
  const cfg = arcadeConfig();
  if (!cfg) return { ok: false, reason: 'unavailable', status: 503 };
  const def = arcadeOperations[op];
  const payload = def.method === 'GET' ? '' : JSON.stringify(body ?? {});
  if (payload.length > ARCADE_REQUEST_LIMIT)
    return { ok: false, reason: 'invalid', status: 400 };
  const iat = Math.floor(now / 1000);
  const token = signArcadeToken(
    {
      v: ARCADE_CONTRACT_VERSION,
      iss: ARCADE_ISSUER,
      aud: cfg.audience,
      kid: cfg.keyId,
      sub: access.collectorId,
      dsc: access.discordId,
      adm: true,
      iat,
      exp: iat + ARCADE_TOKEN_MAX_TTL_SECONDS / 2,
      jti: randomBytes(16).toString('hex'),
      op,
      m: def.method,
      p: def.path,
      bh: bodyHash(payload),
    },
    cfg.secret,
  );
  try {
    const res = await fetchImpl(cfg.origin + def.path, {
      method: def.method,
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `UglyDex-Bridge ${token}`,
        Accept: 'application/json',
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload || undefined,
    });
    if (!res.ok)
      return {
        ok: false,
        reason: res.status >= 500 ? 'unavailable' : 'rejected',
        status:
          res.status >= 500
            ? 502
            : [400, 404, 409, 429].includes(res.status)
              ? res.status // run not found / wrong state / bad input stay distinguishable
              : 403,
      };
    if (!res.headers.get('content-type')?.startsWith('application/json'))
      return { ok: false, reason: 'invalid', status: 502 };
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > ARCADE_RESPONSE_LIMIT)
      return { ok: false, reason: 'invalid', status: 502 };
    const text = await readCapped(res, ARCADE_RESPONSE_LIMIT);
    if (text === null) return { ok: false, reason: 'invalid', status: 502 };
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, reason: 'unavailable', status: 502 };
  }
}
