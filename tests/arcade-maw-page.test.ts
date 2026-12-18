import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Page from '@/app/arcade/enter-the-maw/page';

const mocks = vi.hoisted(() => ({
  arcadePlayer: vi.fn(),
  enabled: vi.fn(),
  persistent: vi.fn(),
  openPracticeWallet: vi.fn(),
  wallet: vi.fn(),
  reconcile: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(path);
  }),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/arcade-page', () => ({ arcadePlayer: mocks.arcadePlayer }));
vi.mock('@/server/arcade-practice-bank', () => ({
  persistentPracticeEnabled: mocks.persistent,
  openPracticeWallet: mocks.openPracticeWallet,
}));
vi.mock('@/server/arcade-maw-pilot', () => ({
  mawCharmEnabled: mocks.enabled,
  mawPilotView: mocks.wallet,
  canReconcileMawDeposit: mocks.reconcile,
}));
vi.mock('@/components/maw-cabinet', () => ({
  MawCabinet: ({ pilot }: { pilot?: { balanceUnits: number } }) =>
    createElement('div', {
      'data-cabinet': pilot ? 'live' : 'practice',
      'data-balance': pilot?.balanceUnits,
    }),
}));

const render = async (params: Record<string, string> = {}) =>
  renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.arcadePlayer.mockResolvedValue({
    collectorId: 'owner',
    discordId: 'owner',
  });
  mocks.enabled.mockReturnValue(true);
  mocks.persistent.mockReturnValue(true);
  mocks.openPracticeWallet.mockResolvedValue({
    units: 8000n,
    revision: 2,
    gameState: {
      bet: 25,
      free: 0,
      last: 0,
      bonusTotal: 0,
      charges: {},
      portalWaves: 0,
      roundPaid: 0,
    },
  });
  mocks.wallet.mockResolvedValue({
    balanceUnits: 580,
    revision: 4,
    availableBackingUnits: 2_222_000,
  });
  mocks.reconcile.mockResolvedValue(false);
});

describe('Enter the Maw admin modes', () => {
  it('opens the canonical page with the verified CHARM wallet', async () => {
    const html = await render();
    expect(html).toContain('data-cabinet="live" data-balance="580"');
    expect(html).toContain('Real Credits');
    expect(html).toContain('href="/arcade/enter-the-maw?practice=1"');
  });

  it('uses Practice for explicit requests and when Real Credits are disabled', async () => {
    expect(await render({ practice: '1' })).toContain(
      'data-cabinet="practice"',
    );
    expect(mocks.openPracticeWallet).toHaveBeenCalledWith({
      collectorId: 'owner',
      discordId: 'owner',
    });
    mocks.enabled.mockReturnValue(false);
    expect(await render()).toContain('data-cabinet="practice"');
    expect(mocks.wallet).not.toHaveBeenCalled();
  });

  it('pauses Practice when its shared wallet is disabled', async () => {
    mocks.persistent.mockReturnValue(false);
    const html = await render({ practice: '1' });
    expect(html).toContain('Practice is paused.');
    expect(html).not.toContain('data-cabinet=');
    expect(mocks.openPracticeWallet).not.toHaveBeenCalled();
  });

  it('withholds play when the live wallet is unavailable', async () => {
    mocks.wallet.mockRejectedValueOnce(new Error('No wallet connection'));
    const html = await render();
    expect(html).toContain('Real Credits are temporarily unavailable.');
    expect(html).not.toContain('data-cabinet=');
  });

  it('keeps old explicit practice links separate from live play', async () => {
    await expect(render({ rehearsal: '1' })).rejects.toThrow(
      '/arcade/enter-the-maw?practice=1',
    );
    await expect(render({ charm: '0' })).rejects.toThrow(
      '/arcade/enter-the-maw?practice=1',
    );
    await expect(render({ charm: '1' })).rejects.toThrow(
      /^\/arcade\/enter-the-maw$/,
    );
    expect(mocks.wallet).not.toHaveBeenCalled();
  });

  it('requires Arcade admin access before looking up a wallet', async () => {
    mocks.arcadePlayer.mockRejectedValueOnce(new Error('Not found'));
    await expect(render()).rejects.toThrow('Not found');
    expect(mocks.wallet).not.toHaveBeenCalled();
  });
});
it('mounts guest play without accessing a persistent balance', async () => {
  mocks.arcadePlayer.mockResolvedValue(null);
  expect(await render({ charm: '1' })).toContain('data-cabinet="practice"');
  expect(mocks.wallet).not.toHaveBeenCalled();
  expect(mocks.openPracticeWallet).not.toHaveBeenCalled();
});
