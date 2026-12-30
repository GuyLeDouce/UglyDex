import { expect, it, vi } from 'vitest';
import { parseGwei, keccak256 } from 'viem';
import { asDraft, planFields, exactMint } from '@/domain/agent';
import {
  competitiveTip,
  phaseSevenSummary,
  summarize,
  recommend,
  replacement,
} from '@/domain/competition';
import { prepare, broadcast } from '@/server/agent-relay';
const sample = {
  provider: 'a',
  block: 100,
  tip: 100000n,
  base: 1000000n,
  fill: 0.4,
};
const market = summarize([sample])!;
const p = planFields.parse({
  id: crypto.randomUUID(),
  contract: '0x1111111111111111111111111111111111111111',
  price: '0.0001',
  quantity: 1,
  nonce: 2,
  minutes: 5,
  starts: 1900000000,
  fee: '0.01',
  gasCeiling: '0.02',
  tip: '0.0001',
  budget: '0.002',
  maxBump: 100,
  retries: 2,
});
it('drops lagging providers and ignores an outlying reward', () => {
  expect(summarize([])).toBeNull();
  expect(
    summarize([
      sample,
      { ...sample, provider: 'b', block: 97 },
      { ...sample, provider: 'c', tip: 10n ** 15n },
      { ...sample, provider: 'd' },
    ]),
  ).toMatchObject({ providers: ['a', 'c', 'd'], tip: '0.0001' });
});
it('keeps quiet blocks cheap and bounds congestion adjustments', () => {
  for (let i = 0; i <= 100; i++) {
    const m = { ...market, fill: i, tip: '1' };
    expect(competitiveTip(100n, m)).toBe(i < 50 ? 100n : i < 80 ? 200n : 300n);
  }
  expect(competitiveTip(90n, null)).toBe(90n);
});
it.each([
  [25, '0.00012'],
  [50, '0.00014'],
  [100, '0.00019'],
])('selects the smallest sufficient %i percent tier', (tier, tip) => {
  const r = recommend(p, { ...market, fill: 67, tip }, '0.002');
  expect(r.tier).toBe(tier);
  expect(exactMint(r.plan, p.contract)).toEqual({
    ...exactMint(p, p.contract),
    maxFeePerGas: parseGwei(r.plan.fee),
    maxPriorityFeePerGas: parseGwei(r.plan.tip),
  });
  expect(asDraft(r.plan).maxBump).toBe(100);
});
it('enforces original ceiling, opt-in, per-mint and profile budgets', () => {
  for (const changes of [
    { maxBump: 0 },
    { maxBump: undefined },
    { gasCeiling: undefined },
    { gasCeiling: '0.011' },
    { tip: '0.001' },
  ])
    expect(() =>
      replacement(planFields.parse({ ...p, ...changes }), 25),
    ).toThrow();
  expect(() => replacement(p, 26)).toThrow();
  expect(() => recommend(p, market, '0.000116')).toThrow();
  expect(() =>
    recommend({ ...p, budget: '0.000116' }, market, '0.002'),
  ).toThrow();
  expect(() => recommend(p, { ...market, base: '1' }, '0.002')).toThrow();
  expect(() => planFields.parse({ ...p, gasCeiling: '0.009' })).toThrow();
});
it('does not broadcast to stale providers or leak a signature after expiry', async () => {
  const send = vi.fn(async () => keccak256('0x12'));
  const relay = {
    send,
    getChainId: async () => 11155111,
    healthy: async () => false,
  };
  await expect(
    broadcast(prepare([relay]), '0x12', keccak256('0x12'), Infinity),
  ).rejects.toThrow();
  await expect(
    broadcast(
      prepare([{ ...relay, healthy: async () => true }]),
      '0x12',
      keccak256('0x12'),
      Date.now() - 1,
    ),
  ).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
it('separates first-send data from legacy claims and counts failures without inventing timing', () => {
  const row = {
    plan: p,
    id: p.id,
    txHash: 'test',
    attempts: 1,
    status: 'minted',
    note: '',
  };
  const jobs = [30, 52].map((ms) => ({
    ...row,
    releasedAt: new Date(p.starts * 1000 + ms).toISOString(),
  }));
  expect(
    phaseSevenSummary([
      ...jobs,
      { ...jobs[0], plan: { ...p, gasCeiling: undefined } },
      { ...row, status: 'blocked' },
      { ...row, status: 'pending' },
    ]),
  ).toEqual({
    median: 41,
    p95: 52,
    samples: 2,
    count: 3,
    confirmed: 2,
    replacements: 0,
  });
});
