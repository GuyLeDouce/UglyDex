import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  wallets: vi.fn(),
  balances: vi.fn(),
  attestations: vi.fn(),
  admin: vi.fn(),
  identities: vi.fn(),
  profile: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/auth', () => ({
  currentSession: mocks.session,
  authHash: (value: string) => value,
}));
vi.mock('@/server/admin', () => ({ adminActor: mocks.admin }));
vi.mock('@/server/db', () => ({
  db: () => ({
    collectorWallet: { findMany: mocks.wallets },
    historicalIdentityAttribution: { findMany: mocks.attestations },
    collector: { findUnique: mocks.profile },
    externalIdentity: { findMany: mocks.identities },
  }),
}));
vi.mock('@/integrations/blockchain', () => ({
  rpc: () => ({ multicall: mocks.balances }),
  squigsAbi: [],
}));

import { currentSquigHolder } from '@/server/holder-access';
import {
  arcadeAccess,
  arcadeAdminAccess,
  arcadeCanUseRealCredits,
  arcadePracticeOwner,
  callArcade,
} from '@/server/arcade-bridge';
import { claimPortalActor, claimPortalViewer } from '@/server/claim-portal';

const collectorId = '11111111-1111-4111-8111-111111111111';
const discordId = '333333333333333333';
const walletAddress = '0x' + 'a'.repeat(40);
const session = {
  collectorId,
  authMethod: 'DISCORD_OAUTH',
  credentialFingerprint: `DISCORD_OAUTH:${discordId}`,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CHARM_CLAIM_PORTAL_ENABLED', '1');
  vi.stubEnv('CHARM_CLAIM_HOLDERS_ENABLED', '0');
  vi.stubEnv('ARCADE_HOLDERS_ENABLED', '0');
  vi.stubEnv('ARCADE_REAL_HOLDERS_ENABLED', '0');
  vi.stubEnv('ARCADE_HOLDER_RESERVE_CHARM', '0');
  mocks.admin.mockResolvedValue(null);
  mocks.session.mockResolvedValue(session);
  mocks.wallets.mockResolvedValue([{ source: 'SIWE', walletAddress }]);
  mocks.balances.mockResolvedValue([{ status: 'success', result: 1n }]);
  mocks.profile.mockResolvedValue({
    id: collectorId,
    discordTrackingConsent: true,
    identities: [{ externalId: discordId, username: 'Collector' }],
  });
});

afterEach(() => vi.unstubAllEnvs());

it('keeps both routes in admin preview by default', async () => {
  expect(await arcadeAccess()).toBeNull();
  expect(await claimPortalViewer()).toBeNull();
  expect(mocks.balances).not.toHaveBeenCalled();
});

it('uses the current chain balance of active SIWE wallets', async () => {
  expect(await currentSquigHolder()).toEqual(session);
  expect(mocks.wallets).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        status: 'ACTIVE',
        revokedAt: null,
        chainId: 1,
      }),
    }),
  );
  expect(mocks.balances).toHaveBeenCalledWith(
    expect.objectContaining({
      blockTag: 'latest',
      contracts: [
        expect.objectContaining({
          functionName: 'balanceOf',
          args: [walletAddress],
        }),
      ],
    }),
  );
  mocks.balances.mockResolvedValue([{ status: 'success', result: 0n }]);
  expect(await currentSquigHolder()).toBeNull();
  mocks.balances.mockRejectedValue(new Error('RPC offline'));
  expect(await currentSquigHolder()).toBeNull();
});

it('rejects guests, work sessions and collectors without a verified wallet', async () => {
  mocks.session.mockResolvedValueOnce(null);
  expect(await currentSquigHolder()).toBeNull();
  mocks.session.mockResolvedValueOnce({ ...session, authMethod: 'WORK_ADMIN' });
  expect(await currentSquigHolder()).toBeNull();
  mocks.wallets.mockResolvedValueOnce([]);
  expect(await currentSquigHolder()).toBeNull();
  expect(mocks.balances).not.toHaveBeenCalled();
});

it('opens an isolated Practice account without elevating Arcade privileges', async () => {
  vi.stubEnv('ARCADE_HOLDERS_ENABLED', '1');
  const access = await arcadeAccess();
  expect(access?.collectorId).toBe(collectorId);
  expect(arcadePracticeOwner(access!)).toMatch(/^w[A-Za-z0-9_-]{19}$/);
  expect(await arcadeAdminAccess()).toBeNull();
  const fetcher = vi.fn<typeof fetch>();
  expect(await callArcade(access!, 'status', undefined, fetcher)).toMatchObject(
    { ok: false, status: 403 },
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(await claimPortalViewer()).toBeNull();
});

it('lets wallet-authenticated holders see the claim page but requires their Discord OAuth for claims', async () => {
  vi.stubEnv('CHARM_CLAIM_HOLDERS_ENABLED', '1');
  mocks.session.mockResolvedValue({ ...session, authMethod: 'WALLET_SIWE' });
  expect(await claimPortalViewer()).toMatchObject({
    id: collectorId,
    discord: null,
  });
  expect(await claimPortalActor()).toBeNull();
  mocks.session.mockResolvedValue({
    ...session,
    credentialFingerprint: 'other',
  });
  expect(await claimPortalActor()).toBeNull();
  mocks.session.mockResolvedValue(session);
  expect(await claimPortalActor()).toMatchObject({
    discord: { externalId: discordId },
  });
  expect(await arcadeAccess()).toBeNull();
  mocks.balances.mockResolvedValue([{ status: 'success', result: 0n }]);
  expect(await claimPortalActor()).toBeNull();
});

it('requires a signature for a support-linked wallet', async () => {
  mocks.wallets.mockResolvedValue([
    { id: 'wallet', source: 'ADMIN_SUPPORT', walletAddress },
  ]);
  mocks.attestations.mockResolvedValueOnce([]);
  expect(await currentSquigHolder()).toBeNull();
  expect(mocks.balances).not.toHaveBeenCalled();
  mocks.attestations.mockResolvedValueOnce([{ walletAddress }]);
  expect(await currentSquigHolder()).toEqual(session);
  expect(mocks.attestations).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        sourceKey: { in: ['credential:wallet'] },
        collectorId,
        confidence: 'SIGNED',
        effectiveTo: null,
      }),
    }),
  );
});

it('requires the holder Real Credits switch, an approved cap and the matching Discord session', async () => {
  vi.stubEnv('ARCADE_HOLDERS_ENABLED', '1');
  vi.stubEnv('ARCADE_REAL_HOLDERS_ENABLED', '1');
  expect(arcadeCanUseRealCredits((await arcadeAccess())!)).toBe(false);
  expect(mocks.identities).not.toHaveBeenCalled();

  vi.stubEnv('ARCADE_HOLDER_RESERVE_CHARM', '10000000');
  mocks.identities.mockResolvedValue([{ externalId: discordId }]);
  const holder = (await arcadeAccess())!;
  expect(arcadeCanUseRealCredits(holder)).toBe(true);
  expect(arcadePracticeOwner(holder)).not.toEqual(discordId);
  expect(await arcadeAdminAccess()).toBeNull();

  mocks.session.mockResolvedValue({
    ...session,
    credentialFingerprint: 'other',
  });
  expect(arcadeCanUseRealCredits((await arcadeAccess())!)).toBe(false);
  mocks.session.mockResolvedValue({ ...session, authMethod: 'WALLET_SIWE' });
  expect(arcadeCanUseRealCredits((await arcadeAccess())!)).toBe(false);
  mocks.balances.mockResolvedValue([{ status: 'success', result: 0n }]);
  expect(await arcadeAccess()).toBeNull();
});

it('allows verified Discord players to rank without granting holder wallets', async () => {
  vi.stubEnv('ARCADE_HOLDERS_ENABLED', '1');
  vi.stubEnv('ARCADE_REAL_HOLDERS_ENABLED', '1');
  vi.stubEnv('ARCADE_HOLDER_RESERVE_CHARM', '10000000');
  mocks.wallets.mockResolvedValue([]);
  mocks.identities.mockResolvedValue([{ externalId: discordId }]);
  const player = await arcadeAccess();
  expect(player?.practiceId).toMatch(/^w.{19}$/);
  expect(player?.discordId).toBe('');
  expect(arcadeCanUseRealCredits(player!)).toBe(false);
  mocks.session.mockResolvedValue({
    ...session,
    credentialFingerprint: 'wrong',
  });
  expect(await arcadeAccess()).toBeNull();
  mocks.session.mockResolvedValue(null);
  expect(await arcadeAccess()).toBeNull();
});
