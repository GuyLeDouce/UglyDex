import { expect, it, vi } from 'vitest';
import { keccak256, parseGwei, type Hex } from 'viem';
import { prepare, broadcast } from '@/server/agent-relay';
import { advice, race, outlook } from '@/domain/beast';
import { validateTerms } from '@/server/agent-scout';
import type { Scan } from '@/domain/mission';
import type { Draft } from '@/domain/agent';

const raw = '0x1234' as const,
  hash = keccak256(raw);
function relay(chain = 11155111, result: Hex = hash) {
  return {
    getChainId: async () => chain,
    send: vi.fn(async (bytes: Hex) => {
      expect(bytes).toBe(raw);
      return result;
    }),
  };
}
it('only fans out identical bytes on Sepolia, accepts a matching acknowledgment', async () => {
  const wrong = relay(1),
    a = relay(),
    b = relay(),
    stale = relay(11155111, '0x00');
  a.send.mockRejectedValueOnce(Error('timeout'));
  await expect(
    broadcast(prepare([wrong, a, b, stale]), raw, hash, Date.now() + 10000),
  ).resolves.toBe(hash);
  expect(wrong.send).not.toHaveBeenCalled();
  for (const node of [a, b, stale])
    expect(node.send.mock.calls).toEqual([[raw]]);
});
it('does not accept a mismatched hash, or send changed or expired data', async () => {
  const a = relay(11155111, '0xffff'),
    nodes = prepare([a]);
  await expect(broadcast(nodes, raw, hash, Date.now())).rejects.toThrow();
  await expect(broadcast(nodes, '0x5678', hash, Infinity)).rejects.toThrow();
  expect(a.send).not.toHaveBeenCalled();
  await expect(broadcast(nodes, raw, hash, Infinity)).rejects.toThrow();
});
it('skips an offline relay without stalling the healthy provider', async () => {
  const bad = relay(),
    good = relay();
  bad.getChainId = async () => {
    throw Error('offline');
  };
  await expect(
    broadcast(prepare([bad, good]), raw, hash, Infinity),
  ).resolves.toBe(hash);
  expect(bad.send).not.toHaveBeenCalled();
});
it('compares identical rival arrivals across release speeds', () => {
  expect(race(0, 100, 1, 1000).wins).toBe(100);
  expect(race(1000, 100, 100, 1000).wins).toBe(0);
  expect(race(75, 100, 10, 1000).wins).toBeGreaterThan(
    race(600, 100, 10, 1000).wins,
  );
  expect(race(600, 100, 10, 1000)).toEqual(race(600, 100, 10, 1000));
});
it('reports historical spikes and unusable caps, tolerates unavailable history', () => {
  expect(outlook([], 0n)).toBeUndefined();
  expect(outlook([1n, 1n, 1n], 1n)?.volatile).toBe(false);
  expect(outlook([1n, 1n, 10n, 1n], 1n)).toMatchObject({
    volatile: true,
    ceiling: '0.000000021',
  });
  expect(outlook([1n, 1n, parseGwei('5')], 1n)?.overLimit).toBe(true);
});
it('requires phase-specific pricing for payments', () => {
  const s = { price: '0.001' } as Scan;
  const p = { method: 'allowlist', price: '0.001' } as Draft;
  expect(() => validateTerms(s, p)).toThrow(/Payment/);
  expect(() => validateTerms({ ...s, wlPrice: '0.002' }, p)).toThrow(/price/);
  expect(() => validateTerms({ ...s, wlPrice: '0.001' }, p)).not.toThrow();
});
it('provides warning-specific recovery instructions', () => {
  expect(advice('gas near cap')).toContain('sign');
  expect(advice('low supply')).toContain('Quantity');
  expect(advice('RPC unavailable')).toContain('duplicate');
});

it('marks first actual send once, excluding unavailable relays', async () => {
  const mark = vi.fn();
  await expect(
    broadcast(prepare([relay(1)]), raw, hash, Infinity, mark),
  ).rejects.toThrow();
  expect(mark).not.toHaveBeenCalled();
  await broadcast(prepare([relay(), relay()]), raw, hash, Infinity, mark);
  expect(mark).toHaveBeenCalledTimes(1);
});
