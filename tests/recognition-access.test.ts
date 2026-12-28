import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAddress, zeroAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { parseSiweMessage } from 'viem/siwe';
import { POST } from '@/app/api/recognition/session/route';
import { recognitionOwner } from '@/server/recognition-access';
import { authHash, sessionCookie } from '@/server/auth';
import { adminActor } from '@/server/admin';
import { RECOGNITION_STATEMENT } from '@/domain/recognition';

// Use real SIWE signatures from a disposable wallet. Change only the approved
// test address, never the deployed signer or verification algorithm.
const mocks = vi.hoisted(() => ({
  owner: '',
  jar: new Map<string, string>(),
  records: new Map<string, Record<string, unknown>>(),
  session: vi.fn(),
  wallets: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  rate: vi.fn(),
}));
vi.mock('@/domain/recognition', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/recognition')>();
  return {
    ...actual,
    assertSigner: (v: string) => {
      if (getAddress(v) !== mocks.owner) throw new Error('Wrong owner');
      return getAddress(v);
    },
  };
});
vi.mock('@/server/env', () => ({
  readEnv: () => ({
    NODE_ENV: 'production',
    ADMIN_OWNER_DISCORD_ID: '333333333333333333',
    PUBLIC_BASE_URL: 'https://uglydex.com',
    AUTH_SECRET: 'a temporary local unit test secret'.repeat(2),
  }),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      mocks.jar.has(name) ? { value: mocks.jar.get(name) } : undefined,
    set: (
      name: string,
      value: string,
      options: { httpOnly: boolean; secure: boolean; maxAge: number },
    ) => {
      expect(options.httpOnly).toBe(true);
      expect(options.secure).toBe(true);
      expect(options.maxAge).toBeGreaterThan(0);
      mocks.jar.set(name, value);
    },
    delete: (name: string) => mocks.jar.delete(name),
  }),
}));
vi.mock('@/server/db', () => {
  const data = {
    authChallenge: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        mocks.records.get(where.id) ?? null,
      create: mocks.create,
      deleteMany: mocks.remove,
    },
    collectorWallet: { findMany: mocks.wallets },
    authSession: { findUnique: mocks.session },
    rateLimitBucket: { upsert: mocks.rate },
  };
  return {
    db: () => ({
      ...data,
      $transaction: (fn: (tx: typeof data) => unknown) => fn(data),
    }),
  };
});
const owner = privateKeyToAccount(generatePrivateKey());
const other = privateKeyToAccount(generatePrivateKey());
const site = 'https://uglydex.com';
function post(body: unknown, origin = site) {
  return POST(
    new Request(site + '/api/recognition/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify(body),
    }),
  );
}
async function signIn() {
  const res = await post({ action: 'challenge', address: owner.address });
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const { message } = await res.json();
  const signature = await owner.signMessage({ message });
  return { message, signature };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner = owner.address;
  mocks.jar.clear();
  mocks.records.clear();
  mocks.wallets.mockResolvedValue([]);
  mocks.session.mockResolvedValue(null);
  mocks.rate.mockResolvedValue({ count: 1 });
  mocks.create.mockImplementation(async ({ data }) =>
    mocks.records.set(data.id, { ...data, consumedAt: null }),
  );
  mocks.remove.mockImplementation(async ({ where }) => {
    const row = mocks.records.get(where.id);
    if (!row || row.kind !== where.kind) return { count: 0 };
    mocks.records.delete(where.id);
    return { count: 1 };
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('recognition only sign-in', () => {
  it('requires the approved account and an exact same-origin POST', async () => {
    expect(await recognitionOwner()).toBeNull();
    expect(
      (
        await post(
          { action: 'challenge', address: owner.address },
          'https://example.org',
        )
      ).status,
    ).toBe(400);
    expect(
      (await post({ action: 'challenge', address: other.address })).status,
    ).toBe(400);
    expect(
      (await post({ action: 'challenge', address: zeroAddress })).status,
    ).toBe(400);
    expect(
      (
        await post({
          action: 'challenge',
          address: owner.address,
          collectorId: 'one',
        })
      ).status,
    ).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it('creates a short independent grant, leaves the collector cookie alone and never grants admin', async () => {
    mocks.jar.set(sessionCookie, 'existing-session');
    const { message, signature } = await signIn();
    const parsed = parseSiweMessage(message);
    expect(parsed).toMatchObject({
      statement: RECOGNITION_STATEMENT,
      domain: 'uglydex.com',
      uri: site + '/recognition',
      chainId: 1,
      address: owner.address,
    });
    expect(parsed.expirationTime!.getTime() - parsed.issuedAt!.getTime()).toBe(
      300000,
    );
    const nonce = mocks.jar.get('uglydex_recognition_nonce')!;
    expect(await recognitionOwner()).toBeNull();
    expect((await post({ action: 'verify', signature })).status).toBe(200);
    expect(await recognitionOwner()).toBe('card-session');
    expect(mocks.jar.get(sessionCookie)).toBe('existing-session');
    expect(mocks.jar.has('uglydex_recognition_nonce')).toBe(false);
    expect(mocks.jar.get('uglydex_recognition_session')).not.toBe(nonce);
    expect(mocks.wallets).not.toHaveBeenCalled();
    expect(await adminActor()).toBeNull();
    mocks.jar.set('uglydex_recognition_nonce', nonce);
    expect((await post({ action: 'verify', signature })).status).toBe(400);
    const grant = mocks.jar.get('uglydex_recognition_session')!;
    expect((await post({ action: 'logout' })).status).toBe(200);
    expect(mocks.jar.get(sessionCookie)).toBe('existing-session');
    expect(mocks.jar.has('uglydex_recognition_session')).toBe(false);
    mocks.jar.set('uglydex_recognition_session', grant);
    expect(await recognitionOwner()).toBeNull();
  });
  it('checks the actual signature, challenge type, exact signed message and expiry', async () => {
    vi.useFakeTimers();
    const { message, signature } = await signIn();
    const wrong = await other.signMessage({ message });
    expect((await post({ action: 'verify', signature: wrong })).status).toBe(
      400,
    );
    const row = [...mocks.records.values()][0];
    row.kind = 'wallet';
    expect((await post({ action: 'verify', signature })).status).toBe(400);
    row.kind = 'RECOGNITION_SIWE';
    row.message = message.replace('/recognition', '/connect');
    expect((await post({ action: 'verify', signature })).status).toBe(400);
    row.message = message;
    vi.advanceTimersByTime(300001);
    expect((await post({ action: 'verify', signature })).status).toBe(400);
    expect(await recognitionOwner()).toBeNull();
  });
  it('rejects concurrent replay and expires a separate card session after an hour', async () => {
    vi.useFakeTimers();
    const { signature } = await signIn();
    const responses = await Promise.all([
      post({ action: 'verify', signature }),
      post({ action: 'verify', signature }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await recognitionOwner()).toBe('card-session');
    vi.advanceTimersByTime(3600001);
    expect(await recognitionOwner()).toBeNull();
  });
  it('accepts only the exact signed active wallet on an existing collector session', async () => {
    mocks.jar.set(sessionCookie, 'wallet-session');
    const proof = (address: string) =>
      authHash('WALLET_SIWE:' + address.toLowerCase());
    const session = {
      collectorId: 'existing',
      authMethod: 'WALLET_SIWE',
      credentialFingerprint: proof(other.address),
      expiresAt: new Date(Date.now() + 600000),
    };
    mocks.session.mockResolvedValue(session);
    mocks.wallets.mockResolvedValue([
      { walletAddress: owner.address.toLowerCase() },
      { walletAddress: other.address },
    ]);
    expect(await recognitionOwner()).toBeNull();
    session.credentialFingerprint = proof(owner.address);
    expect(await recognitionOwner()).toBe('wallet-session');
    expect(await adminActor()).toBeNull();
    expect(mocks.wallets).toHaveBeenCalledWith({
      where: {
        collectorId: 'existing',
        chainId: 1,
        status: 'ACTIVE',
        revokedAt: null,
        collector: { mergedIntoCollectorId: null },
      },
      select: { walletAddress: true },
    });
    mocks.wallets.mockResolvedValue([]);
    expect(await recognitionOwner()).toBeNull();
    mocks.wallets.mockResolvedValue([{ walletAddress: owner.address }]);
    session.authMethod = 'DISCORD_OAUTH';
    expect(await recognitionOwner()).toBeNull();
    session.authMethod = 'WALLET_SIWE';
    session.expiresAt = new Date(Date.now() - 1);
    expect(await recognitionOwner()).toBeNull();
  });
});
