import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Versioned UglyDex -> Arcade service contract. See docs/arcade/contract.md. */
export const ARCADE_CONTRACT_VERSION = 1;
export const ARCADE_ISSUER = 'uglydex';
export const ARCADE_TOKEN_MAX_TTL_SECONDS = 60;
export const ARCADE_RESPONSE_LIMIT = 256 * 1024;
export const ARCADE_REQUEST_LIMIT = 4096;

/** Explicit method/path allowlist. Nothing outside this table is ever called. */
export const arcadeOperations = {
  status: { method: 'GET', path: '/internal/uglydex/v1/status' },
  insquigniationSummary: {
    method: 'GET',
    path: '/internal/uglydex/v1/insquigniation/summary',
  },
  mawPracticeSpin: {
    method: 'POST',
    path: '/internal/uglydex/v1/maw/practice/spin',
  },
  walletStatus: { method: 'GET', path: '/internal/uglydex/v1/wallet' },
} as const;
export type ArcadeOperation = keyof typeof arcadeOperations;

export type ArcadeClaims = {
  v: number;
  iss: string;
  aud: string;
  kid: string;
  /** UglyDex collector UUID, server generated. */
  sub: string;
  /** Authenticated Discord snowflake of the admin, server generated. */
  dsc: string;
  adm: true;
  iat: number;
  exp: number;
  /** Unique nonce; the Arcade service must reject a repeat until exp. */
  jti: string;
  op: string;
  m: string;
  p: string;
  /** sha256 hex of the exact request body ('' hash of empty string for none). */
  bh: string;
};

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export const bodyHash = (body: string) =>
  createHash('sha256').update(body).digest('hex');

export function signArcadeToken(claims: ArcadeClaims, secret: string) {
  const payload = b64(JSON.stringify(claims));
  const sig = createHmac('sha256', secret)
    .update('v1.' + payload)
    .digest('base64url');
  return `v1.${payload}.${sig}`;
}

/** Reference verification (also used by tests and the Arcade service spec). */
export function verifyArcadeToken(
  token: string,
  secret: string,
  expect: {
    aud: string;
    kid: string;
    method: string;
    path: string;
    body: string;
    now?: number;
  },
): ArcadeClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const want = createHmac('sha256', secret)
    .update('v1.' + parts[1])
    .digest();
  const got = Buffer.from(parts[2], 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let c: ArcadeClaims;
  try {
    c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const now = Math.floor((expect.now ?? Date.now()) / 1000);
  const op = Object.values(arcadeOperations).find(
    (o) => o.method === c.m && o.path === c.p,
  );
  if (
    c.v !== ARCADE_CONTRACT_VERSION ||
    c.iss !== ARCADE_ISSUER ||
    c.aud !== expect.aud ||
    c.kid !== expect.kid ||
    c.adm !== true ||
    c.m !== expect.method ||
    c.p !== expect.path ||
    !op ||
    c.bh !== bodyHash(expect.body) ||
    !/^[0-9a-f-]{36}$/.test(c.sub) ||
    !/^\d{17,20}$/.test(c.dsc) ||
    !/^[0-9a-f]{32}$/.test(c.jti) ||
    !Number.isInteger(c.iat) ||
    !Number.isInteger(c.exp) ||
    c.exp - c.iat > ARCADE_TOKEN_MAX_TTL_SECONDS ||
    c.iat > now + 5 ||
    c.exp <= now
  )
    return null;
  return c;
}

/** Strict validation of the only client-supplied input forwarded (practice spin). */
export function parsePracticeSpin(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const allowed = new Set(['bet', 'portalOnly', 'state']);
  if (Object.keys(o).some((k) => !allowed.has(k))) return null;
  const bet = o.bet === undefined ? 25 : o.bet;
  if (
    !Number.isSafeInteger(bet) ||
    (bet as number) < 5 ||
    (bet as number) > 1000
  )
    return null;
  if (o.portalOnly !== undefined && typeof o.portalOnly !== 'boolean')
    return null;
  const out: Record<string, unknown> = { bet, practice: true };
  if (o.portalOnly) out.portalOnly = true;
  if (o.state !== undefined) {
    if (!o.state || typeof o.state !== 'object' || Array.isArray(o.state))
      return null;
    if (JSON.stringify(o.state).length > 1024) return null;
    out.state = o.state;
  }
  return out;
}
