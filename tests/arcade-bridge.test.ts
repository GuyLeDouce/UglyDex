import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  arcadeOperations,
  bodyHash,
  parsePracticeSpin,
  signArcadeToken,
  verifyArcadeToken,
} from '@/domain/arcade-contract';

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  session: vi.fn(),
  identity: vi.fn(),
  env: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/admin', () => ({ adminActor: mocks.actor }));
vi.mock('@/server/auth', () => ({
  currentSession: mocks.session,
  requireOrigin: () => {},
  rateLimit: async () => {},
}));
vi.mock('@/server/db', () => ({
  db: () => ({ externalIdentity: { findFirst: mocks.identity } }),
}));
vi.mock('@/server/env', () => ({ readEnv: mocks.env }));
import { arcadeAccess, callArcade } from '@/server/arcade-bridge';
import { arcadeConfig } from '@/server/arcade-config';

const owner = '333333333333333333';
const cid = '11111111-1111-1111-1111-111111111111';
const good = {
  ARCADE_BRIDGE_ENABLED: '1',
  ARCADE_SERVICE_ORIGIN: 'https://arcade.example.test',
  ARCADE_BRIDGE_KEY_ID: 'k1',
  ARCADE_BRIDGE_SECRET: 's'.repeat(40),
};
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(process.env, good);
  mocks.env.mockReturnValue({ ADMIN_DISCORD_IDS: owner });
  mocks.actor.mockResolvedValue('collector:' + cid);
  mocks.session.mockResolvedValue({ collectorId: cid });
  mocks.identity.mockResolvedValue({ externalId: owner });
});

describe('access matrix', () => {
  it('allows only the verified admin collector', async () => {
    expect(await arcadeAccess()).toEqual({
      collectorId: cid,
      discordId: owner,
    });
  });
  it('fails closed for guests, members, work sessions, mismatches, revoked identity', async () => {
    mocks.actor.mockResolvedValue(null);
    expect(await arcadeAccess()).toBeNull();
    mocks.actor.mockResolvedValue('work:' + cid);
    expect(await arcadeAccess()).toBeNull();
    mocks.actor.mockResolvedValue('collector:other');
    expect(await arcadeAccess()).toBeNull();
    mocks.actor.mockResolvedValue('collector:' + cid);
    mocks.session.mockResolvedValue(null);
    expect(await arcadeAccess()).toBeNull();
    mocks.session.mockResolvedValue({ collectorId: cid });
    mocks.identity.mockResolvedValue(null);
    expect(await arcadeAccess()).toBeNull();
  });
  it('ignores spoofed headers (no header input exists)', async () => {
    expect(arcadeAccess.length).toBe(0);
  });
});

describe('config', () => {
  it('is off by default and rejects unsafe origins', () => {
    expect(arcadeConfig({})).toBeNull();
    expect(
      arcadeConfig({ ...good, ARCADE_SERVICE_ORIGIN: 'http://evil.test' }),
    ).toBeNull();
    expect(
      arcadeConfig({ ...good, ARCADE_SERVICE_ORIGIN: 'https://a.test/x?y' }),
    ).toBeNull();
    expect(arcadeConfig({ ...good, ARCADE_BRIDGE_SECRET: 'short' })).toBeNull();
    expect(arcadeConfig({ ...good, ARCADE_BRIDGE_ENABLED: '0' })).toBeNull();
    expect(arcadeConfig(good)).not.toBeNull();
  });
});

describe('signed requests', () => {
  const access = { collectorId: cid, discordId: owner };
  it('sends a bound, short-lived, unique token to the fixed origin only', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"ok":1}', {
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const now = Date.now();
    await callArcade(access, 'mawPracticeSpin', { bet: 25 }, f, now);
    await callArcade(access, 'mawPracticeSpin', { bet: 25 }, f, now);
    const def = arcadeOperations.mawPracticeSpin;
    expect(calls[0].url).toBe('https://arcade.example.test' + def.path);
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Cookie).toBeUndefined();
    const tok = h.Authorization.replace('UglyDex-Bridge ', '');
    const claims = verifyArcadeToken(tok, good.ARCADE_BRIDGE_SECRET, {
      aud: 'ugly-arcade',
      kid: 'k1',
      method: 'POST',
      path: def.path,
      body: calls[0].init.body as string,
      now,
    });
    expect(claims?.sub).toBe(cid);
    expect(claims!.exp - claims!.iat).toBeLessThanOrEqual(60);
    const t2 = (calls[1].init.headers as Record<string, string>).Authorization;
    expect(t2).not.toBe(h.Authorization); // unique nonce
    expect(calls[0].init.redirect).toBe('error');
  });
  it('verifier rejects tampering, expiry, wrong audience, path or body', () => {
    const iat = Math.floor(Date.now() / 1000);
    const p = arcadeOperations.status;
    const c = {
      v: 1,
      iss: 'uglydex',
      aud: 'ugly-arcade',
      kid: 'k1',
      sub: cid,
      dsc: owner,
      adm: true as const,
      iat,
      exp: iat + 30,
      jti: 'a'.repeat(32),
      op: 'status',
      m: p.method,
      p: p.path,
      bh: bodyHash(''),
    };
    const secret = good.ARCADE_BRIDGE_SECRET;
    const base = {
      aud: 'ugly-arcade',
      kid: 'k1',
      method: 'GET',
      path: p.path,
      body: '',
    };
    const t = signArcadeToken(c, secret);
    expect(verifyArcadeToken(t, secret, base)).not.toBeNull();
    expect(verifyArcadeToken(t, 'x'.repeat(40), base)).toBeNull();
    expect(verifyArcadeToken(t, secret, { ...base, aud: 'other' })).toBeNull();
    expect(verifyArcadeToken(t, secret, { ...base, body: 'x' })).toBeNull();
    expect(verifyArcadeToken(t, secret, { ...base, path: '/x' })).toBeNull();
    expect(
      verifyArcadeToken(t, secret, { ...base, now: (iat + 120) * 1000 }),
    ).toBeNull();
    expect(
      verifyArcadeToken(
        signArcadeToken({ ...c, exp: iat + 3600 }, secret),
        secret,
        base,
      ),
    ).toBeNull();
    expect(
      verifyArcadeToken(
        signArcadeToken({ ...c, p: '/internal/other', m: 'GET' }, secret),
        secret,
        { ...base, path: '/internal/other' },
      ),
    ).toBeNull();
  });
  it('fails closed on missing config, errors, wrong type and redirects', async () => {
    const ok = (s: number, ct = 'application/json') =>
      (async () =>
        new Response('{}', {
          status: s,
          headers: { 'content-type': ct },
        })) as unknown as typeof fetch;
    expect((await callArcade(access, 'status', undefined, ok(500))).ok).toBe(
      false,
    );
    expect((await callArcade(access, 'status', undefined, ok(401))).ok).toBe(
      false,
    );
    expect(
      (await callArcade(access, 'status', undefined, ok(200, 'text/html'))).ok,
    ).toBe(false);
    const boom = (async () => {
      throw new Error('redirect');
    }) as unknown as typeof fetch;
    expect((await callArcade(access, 'status', undefined, boom)).ok).toBe(
      false,
    );
    delete process.env.ARCADE_BRIDGE_ENABLED;
    expect(await callArcade(access, 'status')).toMatchObject({
      ok: false,
      reason: 'unavailable',
    });
  });
  it('has no exchange, payout or real-value operations', () => {
    expect(Object.keys(arcadeOperations).sort()).toEqual([
      'insquigniationPracticeActive',
      'insquigniationPracticeAdvance',
      'insquigniationPracticeChoice',
      'insquigniationPracticeStart',
      'insquigniationSummary',
      'mawPracticeSpin',
      'status',
      'walletStatus',
    ]);
    expect(JSON.stringify(arcadeOperations)).not.toMatch(
      /exchange|test-arcade|grant/,
    );
  });
});

describe('practice input validation', () => {
  it('accepts only bounded practice fields', () => {
    expect(parsePracticeSpin({ bet: 25 })).toMatchObject({
      bet: 25,
      practice: true,
    });
    expect(parsePracticeSpin({ bet: 25, buyFrenzy: true })).toBeNull();
    expect(parsePracticeSpin({ bet: 2 })).toBeNull();
    expect(parsePracticeSpin({ bet: '25' })).toBeNull();
    expect(parsePracticeSpin([])).toBeNull();
    expect(
      parsePracticeSpin({ bet: 25, state: { x: 'a'.repeat(2000) } }),
    ).toBeNull();
  });
});
