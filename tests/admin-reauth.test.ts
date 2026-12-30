import { expect, it, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { POST } from '@/app/api/auth/admin-wallet/route';
import { adminActor, adminLoginCandidate } from '@/server/admin';
import { authHash } from '@/server/auth';
const mocks = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  session: vi.fn(),
  createSession: vi.fn(),
  active: vi.fn(),
  challenge: vi.fn(),
  save: vi.fn(),
  consume: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: () => ({
    get: (key: string) => ({ value: mocks.cookies.get(key) }),
    set: (key: string, value: string) => mocks.cookies.set(key, value),
  }),
}));
vi.mock('@/server/env', () => ({
  readEnv: () => ({
    AUTH_SECRET: 'test'.repeat(10),
    ADMIN_DISCORD_IDS: '333333333333333333',
    PUBLIC_BASE_URL: 'https://uglydex.com',
  }),
}));
vi.mock('@/server/db', () => {
  const db = {
    authSession: {
      findUnique: mocks.session,
      create: mocks.createSession,
      deleteMany: vi.fn(),
    },
    authChallenge: {
      findFirst: mocks.challenge,
      create: mocks.save,
      updateMany: mocks.consume,
    },
    collectorWallet: { findFirst: mocks.active },
    rateLimitBucket: { upsert: () => ({ count: 1 }) },
    $executeRaw: vi.fn(),
    $transaction: (run: (tx: unknown) => unknown) => run(db),
  };
  return { db: () => db };
});
it('upgrades a stale collector session only with the linked admin signature, rotates the session and rejects replays', async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  vi.stubEnv('ADMIN_WALLET_ADDRESSES', owner.address);
  try {
    const post = (body: object) =>
      POST(
        new Request('https://uglydex.com/api/auth/admin-wallet', {
          method: 'POST',
          headers: { Origin: 'https://uglydex.com' },
          body: JSON.stringify({ address: owner.address, ...body }),
        }),
      );
    expect((await post({ action: 'challenge' })).status).toBe(404);
    mocks.cookies.set('uglydex_session', 'stale');
    mocks.session.mockResolvedValue({
      tokenHash: authHash('stale'),
      collectorId: 'test',
      authMethod: 'WALLET_SIWE',
      credentialFingerprint: authHash(
        'WALLET_SIWE:' + owner.address.toLowerCase(),
      ),
      expiresAt: new Date(Date.now() + 60000),
    });
    expect(await adminLoginCandidate()).toBeNull();
    mocks.active.mockResolvedValue({ id: 'active' });
    expect(await adminActor()).toBeNull();
    expect(await adminLoginCandidate()).toBeTruthy();
    expect(
      (await post({ action: 'challenge', address: other.address })).status,
    ).toBe(404);
    const { nonce, message } = await (
      await post({ action: 'challenge' })
    ).json();
    expect(message).toContain('as an administrator');
    const stored = mocks.save.mock.calls[0][0].data;
    mocks.challenge.mockImplementation(({ where }) =>
      where.id === stored.id ? stored : null,
    );
    const sign = async (account: typeof owner) =>
      post({
        nonce,
        action: 'verify',
        signature: await account.signMessage({ message }),
      });
    expect((await sign(other)).ok).toBe(false);
    expect(mocks.createSession).not.toHaveBeenCalled();
    mocks.consume
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });
    expect((await sign(owner)).ok).toBe(true);
    expect((await sign(owner)).ok).toBe(false);
    expect(mocks.createSession).toHaveBeenCalledTimes(1);
    expect(mocks.cookies.get('uglydex_session')).not.toBe('stale');
    mocks.session.mockResolvedValue(mocks.createSession.mock.calls[0][0].data);
    const grant = mocks.save.mock.calls[1][0].data;
    mocks.challenge.mockImplementation(({ where }) =>
      where.id === grant.id && where.kind === grant.kind ? grant : null,
    );
    expect(await adminActor()).toBe('collector:test');
  } finally {
    vi.unstubAllEnvs();
  }
});
