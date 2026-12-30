import { it, expect, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
const state = vi.hoisted(() => ({
  actor: 'collector:test',
  linked: true,
  used: false,
  message: '',
  uid: 'did:privy:test',
  subject: '',
}));
vi.mock('@/server/admin', () => ({ adminActor: () => state.actor }));
vi.mock('@/server/auth', () => ({
  currentSession: () => ({ collectorId: 'test', tokenHash: 'abc' }),
  requireOrigin: vi.fn(),
  rateLimit: vi.fn(),
  authHash: (s: string) => s,
}));
vi.mock('jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: () => ({ payload: { sub: state.uid } }),
}));
vi.mock('@/server/db', () => ({
  db: () => ({
    collectorWallet: { findFirst: () => state.linked },
    authChallenge: {
      create: ({ data }: { data: { message: string; subject: string } }) => {
        state.message = data.message;
        state.subject = data.subject;
      },
      findFirst: ({ where }: { where: { subject: string } }) =>
        where.subject === state.subject ? { message: state.message } : null,
      updateMany: () => {
        if (state.used) return { count: 0 };
        state.used = true;
        return { count: 1 };
      },
    },
  }),
}));
it('requires a fresh, linked owner signature bound to one Privy user, even for concurrent requests', async () => {
  vi.stubEnv('PRIVY_APP_ID', 'fake');
  vi.stubEnv('PRIVY_APP_SECRET', 'test');
  const send = vi.fn(async () => Response.json({}));
  vi.stubGlobal('fetch', send);
  try {
    const { POST } = await import('@/app/api/admin/wallet/create/route');
    const account = privateKeyToAccount(generatePrivateKey());
    const post = (action: string, signature?: string) =>
      POST(
        new Request('https://uglydex.com/api/admin/wallet/create', {
          method: 'POST',
          body: JSON.stringify({
            address: account.address,
            id: 'id',
            action,
            signature,
          }),
        }),
      );
    state.actor = 'work:test';
    expect((await post('challenge')).status).toBe(404);
    state.actor = 'collector:test';
    state.linked = false;
    expect((await post('challenge')).status).toBe(403);
    state.linked = true;
    expect((await post('challenge')).ok).toBe(true);
    expect((await post('create')).ok).toBe(false);
    expect(
      (
        await post(
          'create',
          await account.signMessage({ message: 'unrelated' }),
        )
      ).ok,
    ).toBe(false);
    const sig = await account.signMessage({ message: state.message });
    state.uid = 'did:privy:other';
    expect((await post('create', sig)).ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
    state.uid = 'did:privy:test';
    const results = await Promise.all([
      post('create', sig),
      post('create', sig),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
