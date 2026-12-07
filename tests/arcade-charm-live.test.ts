import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DripReadError } from '@/integrations/drip';

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  consent: vi.fn(),
  alignment: vi.fn(),
  identity: vi.fn(),
  bindings: vi.fn(),
  read: vi.fn(),
  byMember: vi.fn(),
  byDiscord: vi.fn(),
  config: vi.fn(),
  commit: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/arcade-bridge', () => ({ arcadeAdminAccess: mocks.access }));
vi.mock('@/server/db', () => ({
  db: () => ({
    collector: { findUnique: mocks.consent },
    dripSyncState: { findUnique: mocks.alignment },
    dripIdentity: { findUnique: mocks.identity },
  }),
}));
vi.mock('@/server/drip-alignment-revalidation', () => ({
  priorDripBindings: mocks.bindings,
}));
vi.mock('@/server/launch', () => ({ launchContext: mocks.commit }));
vi.mock('@/server/drip-sync', () => ({
  dripConfig: mocks.config,
  dripRead: mocks.read,
}));

import { liveArcadeCharm } from '@/server/arcade-charm-live';

const access = {
  collectorId: '11111111-1111-1111-1111-111111111111',
  discordId: '333333333333333333',
};
const realm = 'a'.repeat(24);
const currency = 'b'.repeat(24);
const member = 'c'.repeat(24);
const commit = 'd'.repeat(40);
const identity = {
  collectorId: access.collectorId,
  status: 'RESOLVED',
  source: 'VERIFIED_WALLET_LINK',
  dripMemberId: member,
};
function reply(balance: string, extra: Record<string, unknown> = {}) {
  return {
    body: {
      data: [
        {
          id: member,
          credentials: [
            { oauthProvider: 'discord', oauthAccountId: access.discordId },
          ],
          balances: [{ currencyId: currency, balance }],
          ...extra,
        },
      ],
      meta: { totalPages: 1, credentials: { access: true } },
    },
    rate: null,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue(access);
  mocks.consent.mockResolvedValue({ discordTrackingConsent: true });
  mocks.alignment.mockResolvedValue({
    alignment: {},
    alignmentHash: 'reviewed',
    alignmentCommit: commit,
    currencyId: currency,
    errorCode: null,
  });
  mocks.bindings.mockReturnValue({});
  mocks.commit.mockReturnValue({ commit });
  mocks.config.mockReturnValue({
    DRIP_REALM_ID: realm,
    DRIP_REALM_POINT_ID: currency,
  });
  mocks.identity.mockResolvedValue(identity);
  mocks.byMember.mockResolvedValue(reply('42.125'));
  mocks.byDiscord.mockResolvedValue(reply('42.125'));
  mocks.read.mockImplementation((run) =>
    run({
      searchMembersByDripId: mocks.byMember,
      searchMembers: mocks.byDiscord,
    }),
  );
});

describe('owner live CHARM read', () => {
  it('reads the verified member and preserves exact decimals', async () => {
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: true,
      balance: '42.125',
      source: 'DRIP_LIVE_READ',
      economyAlignment: 'verified',
    });
    expect(mocks.byMember).toHaveBeenCalledWith([member]);
    expect(mocks.byDiscord).not.toHaveBeenCalled();
  });

  it('preserves a verified zero balance', async () => {
    mocks.byMember.mockResolvedValue(reply('0'));
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: true,
      balance: '0',
    });
  });

  it('can resolve an exact Discord credential without guessing a member ID', async () => {
    mocks.identity.mockResolvedValue(null);
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: true,
      balance: '42.125',
    });
    expect(mocks.byDiscord).toHaveBeenCalledWith([access.discordId]);
  });

  it('does not call DRIP without tracking consent or with a known economy mismatch', async () => {
    mocks.consent.mockResolvedValueOnce({ discordTrackingConsent: false });
    expect(await liveArcadeCharm(access)).toEqual({
      available: false,
      reason: 'consent_required',
    });
    mocks.alignment.mockResolvedValueOnce({
      currencyId: 'different',
      errorCode: 'CHARM_ECONOMY_MISMATCH',
    });
    expect(await liveArcadeCharm(access)).toEqual({
      available: false,
      reason: 'economy_mismatch',
    });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('does not read a conflicted identity', async () => {
    mocks.identity.mockResolvedValueOnce({ ...identity, status: 'CONFLICT' });
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'identity_conflict',
    });
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('allows only an exact read when cross-service alignment is pending', async () => {
    mocks.alignment.mockResolvedValue(null);
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: true,
      balance: '42.125',
      economyAlignment: 'pending',
    });
    mocks.byMember.mockResolvedValueOnce(reply('5', { balances: [] }));
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'balance_unavailable',
    });
  });

  it('discards a read if a known mismatch appears while DRIP responds', async () => {
    mocks.alignment.mockResolvedValueOnce(null).mockResolvedValueOnce({
      currencyId: currency,
      errorCode: 'CHARM_ECONOMY_MISMATCH',
    });
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'economy_mismatch',
    });
  });

  it('rejects a response with a different member or a missing currency', async () => {
    mocks.byMember.mockResolvedValueOnce(reply('5', { id: 'e'.repeat(24) }));
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'identity_unresolved',
    });
    mocks.byMember.mockResolvedValueOnce(reply('5', { balances: [] }));
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'balance_unavailable',
    });
  });

  it('discards the result after a logout, consent withdrawal or conflicting owner', async () => {
    mocks.access.mockResolvedValueOnce(null);
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'consent_required',
    });
    mocks.consent
      .mockResolvedValueOnce({ discordTrackingConsent: true })
      .mockResolvedValueOnce({ discordTrackingConsent: false });
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'consent_required',
    });
    mocks.identity
      .mockResolvedValueOnce(identity)
      .mockResolvedValueOnce(identity)
      .mockResolvedValueOnce({ ...identity, collectorId: 'other' });
    expect(await liveArcadeCharm(access)).toMatchObject({
      available: false,
      reason: 'identity_conflict',
    });
  });

  it('reports shared rate budget and permission failures without exposing provider data', async () => {
    mocks.read.mockRejectedValueOnce(Error('DRIP_BUDGET_WAIT'));
    expect(await liveArcadeCharm(access)).toEqual({
      available: false,
      reason: 'rate_limited',
    });
    mocks.read.mockRejectedValueOnce(new DripReadError('DRIP_HTTP_403', null));
    expect(await liveArcadeCharm(access)).toEqual({
      available: false,
      reason: 'drip_access_denied',
    });
  });
});
