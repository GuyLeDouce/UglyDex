import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  arcadeOperations,
  bodyHash,
  parsePracticeAdvance,
  parsePracticeChoice,
  parsePracticeStart,
  practiceDto,
  signArcadeToken,
  verifyArcadeToken,
} from '@/domain/arcade-contract';
import { startFixture } from './fixtures/arcade-fixture';

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  session: vi.fn(),
  identity: vi.fn(),
  env: vi.fn(),
  origin: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/admin', () => ({ adminActor: mocks.actor }));
vi.mock('@/server/auth', () => ({
  currentSession: mocks.session,
  requireOrigin: (r: Request) => {
    if (r.headers.get('origin') !== 'https://dex.test')
      throw new Error('ORIGIN_REJECTED');
  },
  rateLimit: async () => {},
}));
vi.mock('@/server/db', () => ({
  db: () => ({ externalIdentity: { findFirst: mocks.identity } }),
}));
vi.mock('@/server/env', () => ({ readEnv: mocks.env }));
import { callArcade, readCapped } from '@/server/arcade-bridge';
import { practiceRoute } from '@/server/arcade-http';

const secret = 's'.repeat(40);
const owner = '333333333333333333';
const cid = '11111111-1111-1111-1111-111111111111';
const access = { collectorId: cid, discordId: owner };
let fx: Awaited<ReturnType<typeof startFixture>>;
beforeAll(async () => {
  fx = await startFixture({ secret });
});
afterAll(() => fx.close());
beforeEach(() => {
  Object.assign(process.env, {
    ARCADE_BRIDGE_ENABLED: '1',
    ARCADE_SERVICE_ORIGIN: fx.origin,
    ARCADE_BRIDGE_KEY_ID: 'k1',
    ARCADE_BRIDGE_SECRET: secret,
  });
  Object.assign(process.env, { NODE_ENV: 'test' });
  mocks.env.mockReturnValue({ ADMIN_DISCORD_IDS: owner });
  mocks.actor.mockResolvedValue('collector:' + cid);
  mocks.session.mockResolvedValue({ collectorId: cid });
  mocks.identity.mockResolvedValue({ externalId: owner });
});

const post = (
  body: unknown,
  origin = 'https://dex.test',
  extra: Record<string, string> = {},
) =>
  new Request('https://dex.test/x', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin, ...extra },
  });

describe('verifier hardening', () => {
  const iat = Math.floor(Date.now() / 1000);
  const def = arcadeOperations.insquigniationPracticeStart;
  const good = {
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
    op: 'insquigniationPracticeStart',
    m: def.method,
    p: def.path,
    bh: bodyHash('{}'),
  };
  const exp = {
    aud: 'ugly-arcade',
    kid: 'k1',
    method: 'POST',
    path: def.path,
    body: '{}',
  };
  const v = (c: unknown) =>
    verifyArcadeToken(signArcadeToken(c as never, secret), secret, exp);
  it('accepts good, rejects malformed claims', () => {
    expect(v(good)).not.toBeNull();
    expect(v({ ...good, op: 'status' })).toBeNull(); // op does not own this path
    expect(v({ ...good, op: '__proto__' })).toBeNull();
    expect(v({ ...good, op: 'toString' })).toBeNull();
    expect(v({ ...good, exp: iat })).toBeNull(); // non-positive ttl
    expect(v({ ...good, exp: iat - 5, iat })).toBeNull();
    expect(v({ ...good, sub: 'x'.repeat(36) })).toBeNull();
    expect(
      v({ ...good, sub: '11111111-1111-1111-1111-11111111111g' }),
    ).toBeNull();
    expect(v({ ...good, dsc: 333333333333333333 })).toBeNull();
    expect(v({ ...good, iat: 1.5 })).toBeNull();
    expect(v({ ...good, adm: 'true' })).toBeNull();
    expect(v(null)).toBeNull();
    expect(v([])).toBeNull();
    expect(v('str')).toBeNull();
    expect(verifyArcadeToken(null as never, secret, exp)).toBeNull();
  });
});

describe('body parsers', () => {
  it('accept only the exact shapes', () => {
    expect(parsePracticeStart({})).toEqual({});
    expect(parsePracticeStart({ clientId: 'x' })).toBeNull();
    expect(parsePracticeStart(null)).toBeNull();
    const c = { runId: cid, questionId: 'q-1', selectedOptionId: null };
    expect(parsePracticeChoice(c)).toEqual(c);
    expect(parsePracticeChoice({ ...c, mode: 'reward' })).toBeNull();
    expect(parsePracticeChoice({ ...c, runId: 'nope' })).toBeNull();
    expect(
      parsePracticeChoice({ ...c, questionId: 'x'.repeat(65) }),
    ).toBeNull();
    expect(parsePracticeChoice({ ...c, selectedOptionId: 5 })).toBeNull();
    expect(parsePracticeChoice({ runId: cid, questionId: 'q' })).toBeNull();
    expect(
      parsePracticeAdvance({ runId: cid, action: 'cashout' }),
    ).not.toBeNull();
    expect(parsePracticeAdvance({ runId: cid, action: 'payout' })).toBeNull();
    expect(
      parsePracticeAdvance({ runId: cid, action: 'continue', score: 9 }),
    ).toBeNull();
  });
});

describe('response cap', () => {
  it('aborts a stream over the UTF-8 byte cap without reading it all', async () => {
    let pulled = 0;
    const body = new ReadableStream({
      pull(c) {
        pulled++;
        c.enqueue(new TextEncoder().encode('€'.repeat(1000)));
        if (pulled > 1000) c.close();
      },
    });
    expect(await readCapped(new Response(body), 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });
  it('counts bytes not characters', async () => {
    const s = '€'.repeat(1500); // 1500 chars, 4500 bytes
    expect(await readCapped(new Response(s), 4000)).toBeNull();
    expect(await readCapped(new Response(s), 5000)).toBe(s);
  });
  it('rejects invalid UTF-8', async () => {
    await expect(
      readCapped(new Response(new Uint8Array([0xff, 0xfe])), 100),
    ).rejects.toThrow();
  });
});

describe('DTO', () => {
  it('drops payout, wallet, mode and unknown fields; labels practice', async () => {
    const start = await callArcade(access, 'insquigniationPracticeStart', {});
    expect(start.ok).toBe(true);
    const dto = practiceDto(start.ok && start.data)!;
    const json = JSON.stringify(dto);
    expect(json).not.toMatch(/payout|walletAddress|0xleak|mode|correct"?:/);
    expect(dto.nonRedeemable).toBe(true);
    expect(dto.run?.question?.options).toHaveLength(4);
    expect(dto.run?.question).not.toHaveProperty('correctOptionId');
    await callArcade(access, 'insquigniationPracticeAdvance', {
      runId: dto.run!.runId,
      action: 'abandon',
    });
  });
  it('accepts the real Arcade shape: localized {en,fr,es} prompts', () => {
    // Found by running the real Arcade PR #4 server: prompt is an object, not a string.
    const dto = practiceDto({
      run: {
        runId: '374029c4-d259-4550-9eca-034e49245721',
        status: 'active',
        currentIndex: 0,
        interviewLength: 15,
        dignityStart: 1,
        dignityRemaining: 1,
        correctCount: 0,
        wrongCount: 0,
        charmStack: 0,
        charmFinal: 0,
        question: {
          id: 'squig-easy-016',
          tier: 1,
          tierLabel: 'Easy',
          progressNumber: 1,
          interviewLength: 15,
          imageKey: 'tierEasy',
          prompt: { en: 'Which action?', fr: 'Quelle action ?', es: 'Cual?' },
          options: [
            { id: 'a', text: 'Signature', label: { en: 'Signature' } },
            { id: 'b', text: 'Approval', label: { en: 'Approval' } },
          ],
          reward: 10,
          timerSeconds: 60,
          startedAt: '2026-12-02T15:53:05.423Z',
          expiresAt: '2026-12-02T15:54:05.423Z',
        },
      },
    });
    expect(dto?.run?.question?.prompt).toBe('Which action?');
    expect(
      practiceDto({ run: { runId: 'x', question: { prompt: { fr: 'x' } } } }),
    ).toBeNull();
  });
  it('rejects malformed service output', () => {
    expect(practiceDto(null)).toBeNull();
    expect(practiceDto({ run: { runId: 'bad' } })).toBeNull();
    expect(
      practiceDto({ run: null, feedback: { wasCorrect: 'yes' } }),
    ).toBeNull();
  });
});

describe('end to end against the fixture contract', () => {
  const who2 = {
    collectorId: '22222222-2222-2222-2222-222222222222',
    discordId: '444444444444444444',
  };
  it('plays, scopes ownership, enforces state and serializes', async () => {
    const s = await callArcade(access, 'insquigniationPracticeStart', {});
    const run = practiceDto(s.ok && s.data)!.run!;
    // another identity cannot touch the run
    const other = await callArcade(who2, 'insquigniationPracticeAdvance', {
      runId: run.runId,
      action: 'abandon',
    });
    expect(other.ok).toBe(false);
    // wrong question id is refused by the service
    const bad = await callArcade(access, 'insquigniationPracticeChoice', {
      runId: run.runId,
      questionId: 'nope',
      selectedOptionId: 'a',
    });
    expect(bad.ok).toBe(false);
    // correct answer then checkpoint
    let r = await callArcade(access, 'insquigniationPracticeChoice', {
      runId: run.runId,
      questionId: run.question!.id,
      selectedOptionId: 'a',
    });
    let d = practiceDto(r.ok && r.data)!;
    expect(d.feedback?.wasCorrect).toBe(true);
    expect(d.nextAction).toBe('continue');
    const adv = await callArcade(access, 'insquigniationPracticeAdvance', {
      runId: run.runId,
      action: 'continue',
    });
    const q2 = practiceDto(adv.ok && adv.data)!.run!.question!;
    r = await callArcade(access, 'insquigniationPracticeChoice', {
      runId: run.runId,
      questionId: q2.id,
      selectedOptionId: 'b',
    });
    d = practiceDto(r.ok && r.data)!;
    expect(d.cashoutAvailable).toBe(true);
    const cash = await callArcade(access, 'insquigniationPracticeAdvance', {
      runId: run.runId,
      action: 'cashout',
    });
    const end = practiceDto(cash.ok && cash.data)!;
    expect(end.final).toBe(true);
    expect(end.run?.status).toBe('cashed_out');
    // finished run cannot be answered again
    const again = await callArcade(access, 'insquigniationPracticeAdvance', {
      runId: run.runId,
      action: 'continue',
    });
    expect(again.ok).toBe(false);
  });
  it('replaying a signed request is rejected by the service', async () => {
    const seen: string[] = [];
    const f = (async (u: string, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).Authorization);
      return fetch(u, init);
    }) as typeof fetch;
    await callArcade(access, 'status', undefined, f);
    const replay = await fetch(fx.origin + arcadeOperations.status.path, {
      headers: { Authorization: seen[0] },
    });
    expect(replay.status).toBe(401);
  });
});

describe('routes', () => {
  it('non-admin gets 404 and the service is never called', async () => {
    mocks.actor.mockResolvedValue(null);
    const before = fx.log.length;
    const r = await practiceRoute(
      post({}),
      'insquigniationPracticeStart',
      parsePracticeStart,
    );
    expect(r.status).toBe(404);
    expect(fx.log.length).toBe(before);
  });
  it('CSRF: wrong origin, cross-site, non-JSON and oversize/invalid bodies fail', async () => {
    const before = fx.log.length;
    expect(
      (
        await practiceRoute(
          post({}, 'https://evil.test'),
          'insquigniationPracticeStart',
          parsePracticeStart,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await practiceRoute(
          post({}, 'https://dex.test', { 'sec-fetch-site': 'cross-site' }),
          'insquigniationPracticeStart',
          parsePracticeStart,
        )
      ).status,
    ).toBe(404);
    const form = new Request('https://dex.test/x', {
      method: 'POST',
      body: '{}',
      headers: { origin: 'https://dex.test', 'content-type': 'text/plain' },
    });
    expect(
      (
        await practiceRoute(
          form,
          'insquigniationPracticeStart',
          parsePracticeStart,
        )
      ).status,
    ).toBe(415);
    expect(
      (
        await practiceRoute(
          post({ clientId: 'x' }),
          'insquigniationPracticeStart',
          parsePracticeStart,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await practiceRoute(
          post({ pad: 'x'.repeat(3000) }),
          'insquigniationPracticeStart',
          parsePracticeStart,
        )
      ).status,
    ).toBe(400);
    expect(fx.log.length).toBe(before);
  });
  it('returns no-store DTO for admin and 503 when unconfigured', async () => {
    const ok = await practiceRoute(
      post({}),
      'insquigniationPracticeStart',
      parsePracticeStart,
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toContain('no-store');
    const body = await ok.json();
    expect(body.nonRedeemable).toBe(true);
    await callArcade(access, 'insquigniationPracticeAdvance', {
      runId: body.run.runId,
      action: 'abandon',
    });
    delete process.env.ARCADE_BRIDGE_ENABLED;
    const off = await practiceRoute(
      new Request('https://dex.test/x'),
      'insquigniationPracticeActive',
    );
    expect(off.status).toBe(503);
  });
});
