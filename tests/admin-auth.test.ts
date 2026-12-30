import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  grant: vi.fn(),
  active: vi.fn(),
  identity: vi.fn(),
  env: vi.fn(),
}));
vi.mock('@/server/auth', () => ({
  currentSession: mocks.session,
  authHash: (s: string) => 'hash:' + s,
}));
vi.mock('@/server/db', () => ({
  db: () => ({
    authChallenge: { findFirst: mocks.grant },
    collectorWallet: { findFirst: mocks.active },
    externalIdentity: { findFirst: mocks.identity },
  }),
}));
vi.mock('@/server/env', () => ({ readEnv: mocks.env }));
import { adminActor } from '@/server/admin';
import { configuredAdminOwner } from '@/domain/admin-profiles';
const owner = '333333333333333333';
beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.mockReturnValue({ ADMIN_DISCORD_IDS: owner });
  mocks.identity.mockResolvedValue({ id: 'identity' });
  mocks.session.mockResolvedValue({
    collectorId: 'collector',
    authMethod: 'DISCORD_OAUTH',
    credentialFingerprint: 'hash:DISCORD_OAUTH:' + owner,
  });
});
describe('owner-only OAuth admin', () => {
  it('rejects anonymous, wallet, legacy and other Discord sessions even on the owner profile', async () => {
    for (const session of [
      null,
      { authMethod: 'WALLET_SIWE' },
      { authMethod: null },
      {
        authMethod: 'DISCORD_OAUTH',
        credentialFingerprint: 'hash:DISCORD_OAUTH:444444444444444444',
      },
    ]) {
      mocks.session.mockResolvedValue(session);
      expect(await adminActor()).toBeNull();
    }
    expect(mocks.identity).not.toHaveBeenCalled();
  });
  it('requires the owner OAuth session and a current authenticated identity', async () => {
    expect(await adminActor()).toBe('collector:collector');
    mocks.identity.mockResolvedValue(null);
    expect(await adminActor()).toBeNull();
  });
  it('fails closed for missing or ambiguous config, including development', async () => {
    expect(configuredAdminOwner(undefined, '')).toBeNull();
    expect(
      configuredAdminOwner(undefined, owner + ',444444444444444444'),
    ).toBeNull();
    expect(configuredAdminOwner(owner, '444444444444444444')).toBe(owner);
    mocks.env.mockReturnValue({ ADMIN_DISCORD_IDS: '' });
    expect(await adminActor()).toBeNull();
  });
});
describe('direct owner wallet login', () => {
  const addresses = ['1', '2', '3'].map((n) => '0x' + n.repeat(40));
  beforeEach(() => {
    vi.stubEnv('ADMIN_WALLET_ADDRESSES', addresses.join(','));
    mocks.grant.mockResolvedValue({ id: 'allowed' });
    mocks.active.mockResolvedValue({ id: 'wallet' });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  function sign(address: string) {
    mocks.session.mockResolvedValue({
      collectorId: 'abc',
      authMethod: 'WALLET_SIWE',
      credentialFingerprint: 'hash:WALLET_SIWE:' + address,
      tokenHash: 'session',
    });
  }
  it.each(addresses)(
    'checks the grant and live wallet for %s',
    async (address) => {
      sign(address);
      expect(await adminActor()).toBe('collector:abc');
      expect(mocks.grant).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            subject: address,
            id: 'hash:wallet-admin:session',
            collectorId: 'abc',
            kind: 'wallet-admin-grant',
            consumedAt: null,
            expiresAt: { gt: expect.any(Date) },
          }),
        }),
      );
      expect(mocks.active).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            walletAddress: address,
            chainId: 1,
            status: 'ACTIVE',
            revokedAt: null,
            collectorId: 'abc',
            collector: { mergedIntoCollectorId: null },
          }),
        }),
      );
    },
  );
  it('rejects other linked wallets, prior sessions, removed credentials and malformed configuration', async () => {
    sign('0x' + '4'.repeat(40));
    expect(await adminActor()).toBeNull();
    sign(addresses[0]);
    mocks.grant.mockResolvedValueOnce(null);
    expect(await adminActor()).toBeNull();
    mocks.active.mockResolvedValueOnce(null);
    expect(await adminActor()).toBeNull();
    vi.stubEnv('ADMIN_WALLET_ADDRESSES', addresses.slice(1).join(','));
    expect(await adminActor()).toBeNull();
    vi.stubEnv('ADMIN_WALLET_ADDRESSES', addresses.join(',') + ',invalid');
    expect(await adminActor()).toBeNull();
  });
});
