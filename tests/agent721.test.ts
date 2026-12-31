import { it, expect, vi } from 'vitest';
import { parseGwei } from 'viem';
import { gasQuote, stressFees } from '@/domain/mission';
import { closeUnsent } from '@/server/agent-gap';
import type { AgentJob } from '@/generated/prisma/client';
const { update, lock } = vi.hoisted(() => ({ update: vi.fn(), lock: vi.fn() }));
vi.mock('@/server/db', () => ({
  db: () => ({
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({ $executeRaw: lock, agentJob: { updateMany: update } }),
  }),
}));
const j = {
  actor: 'actor',
  address: 'wallet',
  id: 'failed',
  updatedAt: new Date(),
  starts: new Date(),
  txHash: 'hash',
} as AgentJob;
it('keeps the signed Rush cap through the observed Batch 1 surge and 10x–1000x spikes', () => {
  const base = 5784n;
  const q = gasQuote(base, 4n, '0.1', 'Ugly Rush');
  expect(q).toEqual({ fee: '0.1', tip: '0.000000008' });
  const tip = parseGwei(q.tip),
    cap = parseGwei(q.fee);
  expect(stressFees(base, tip, cap).map((x) => x.fits)).toEqual([
    true,
    true,
    true,
  ]);
  expect(2807961n + tip).toBeLessThan(cap);
  expect(stressFees(100000n, tip, cap).map((x) => x.fits)).toEqual([
    true,
    true,
    false,
  ]);
  expect(() => gasQuote(cap, 4n, '0.1', 'Ugly Rush')).toThrow();
});
it.each(['blocked', 'expired'] as const)(
  'retires only the unsent suffix on %s',
  async (status) => {
    update.mockReset().mockResolvedValueOnce({ count: 1 });
    await closeUnsent(j, status, 'cause');
    expect(lock).toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[0][0].where).toMatchObject({
      id: j.id,
      txHash: j.txHash,
      updatedAt: j.updatedAt,
      status: 'armed',
      attempts: 0,
      releasedAt: null,
    });
    expect(update.mock.calls[1][0]).toMatchObject({
      where: {
        actor: j.actor,
        address: j.address,
        status: 'armed',
        attempts: 0,
        releasedAt: null,
        starts: { gt: j.starts },
      },
      data: { sealed: null, checkpoint: null, status: 'blocked' },
    });
  },
);
it('cannot cascade a stale close after cancellation, replacement or release', async () => {
  update.mockReset().mockResolvedValueOnce({ count: 0 });
  await closeUnsent(j, 'blocked', 'cause');
  expect(update).toHaveBeenCalledTimes(1);
});
