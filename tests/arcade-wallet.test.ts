import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  view: vi.fn(),
  config: vi.fn(),
  row: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/server/drip-sync', () => ({
  charmBalance: mocks.view,
  dripConfig: mocks.config,
}));
vi.mock('@/server/db', () => ({
  db: () => ({ charmBalance: { findUnique: mocks.row } }),
}));

import { dripBalanceView } from '@/server/arcade-wallet';

const collectorId = '11111111-1111-1111-1111-111111111111';
const realmId = 'a'.repeat(24);
const currencyId = 'b'.repeat(24);
let observedAt: Date;

function currentRow() {
  return {
    balance: '0',
    status: 'CURRENT',
    observedAt,
    collector: { discordTrackingConsent: true },
    dripIdentity: {
      collectorId,
      realmId,
      status: 'RESOLVED',
      dripMemberId: 'member',
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  observedAt = new Date();
  mocks.config.mockReturnValue({
    DRIP_REALM_ID: realmId,
    DRIP_REALM_POINT_ID: currencyId,
    DRIP_STALE_AFTER_MS: 300000,
  });
  mocks.view.mockResolvedValue({
    balance: '0',
    status: 'CURRENT',
    stale: false,
    updatedAt: observedAt.toISOString(),
  });
  mocks.row.mockResolvedValue(currentRow());
});

describe('Arcade read-only CHARM display', () => {
  it('preserves a verified zero balance and never enqueues a refresh', async () => {
    expect(await dripBalanceView(collectorId)).toEqual({
      available: true,
      balance: '0',
      observedAt: observedAt.toISOString(),
    });
    expect(mocks.view).toHaveBeenCalledWith(collectorId, false);
    expect(mocks.row).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          collectorId_realmId_currencyId: {
            collectorId,
            realmId,
            currencyId,
          },
        },
      }),
    );
  });

  it.each(['UNKNOWN', 'CONFLICT', 'UNRESOLVED'])(
    'withholds noncurrent canonical status %s',
    async (status) => {
      mocks.view.mockResolvedValue({
        balance: '123',
        status,
        stale: true,
        updatedAt: observedAt.toISOString(),
      });
      expect(await dripBalanceView(collectorId)).toEqual({ available: false });
      expect(mocks.row).not.toHaveBeenCalled();
    },
  );

  it('withholds stale or missing canonical balances', async () => {
    mocks.view.mockResolvedValueOnce({
      balance: '123',
      status: 'CURRENT',
      stale: true,
      updatedAt: observedAt.toISOString(),
    });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
    mocks.view.mockResolvedValueOnce({
      balance: null,
      status: 'UNKNOWN',
      stale: true,
      updatedAt: null,
    });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
    expect(mocks.row).not.toHaveBeenCalled();
  });

  it('withholds a row after consent is withdrawn', async () => {
    mocks.row.mockResolvedValue({
      ...currentRow(),
      collector: { discordTrackingConsent: false },
    });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
  });

  it.each(['CONFLICT', 'UNRESOLVED', 'REVOKED'])(
    'withholds an identity in status %s',
    async (status) => {
      const row = currentRow();
      mocks.row.mockResolvedValue({
        ...row,
        dripIdentity: { ...row.dripIdentity, status },
      });
      expect(await dripBalanceView(collectorId)).toEqual({ available: false });
    },
  );

  it('withholds mismatched member identity or changed balance', async () => {
    const row = currentRow();
    mocks.row.mockResolvedValueOnce({
      ...row,
      dripIdentity: { ...row.dripIdentity, realmId: 'other' },
    });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
    mocks.row.mockResolvedValueOnce({ ...row, balance: '100' });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
  });

  it('fails closed on missing configuration or database errors', async () => {
    mocks.config.mockImplementationOnce(() => {
      throw Error('unconfigured');
    });
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
    mocks.row.mockRejectedValueOnce(Error('database unavailable'));
    expect(await dripBalanceView(collectorId)).toEqual({ available: false });
  });
});
