import { expect, it, vi } from 'vitest';
import { alternative, exactMint, planFields } from '@/domain/agent';
import { raceStats, outcome } from '@/domain/agent8';
import { chooseOrder } from '@/server/agent-scout';
import { binding, checkSigned, seal, open } from '@/server/agent-guard';
import { privateKeyToAccount } from 'viem/accounts';
import { zeroHash, keccak256 } from 'viem';
import type { Scan } from '@/domain/mission';
vi.mock('@/server/auth', () => ({ authHash: () => 'ab'.repeat(32) }));
const p = planFields.parse({
  method: 'public',
  contract: '0x1111111111111111111111111111111111111111',
  codeHash: zeroHash,
  quantity: 3,
  fallbackQuantity: 1,
  supplyBuffer: 1,
  priority: '0.0005',
  tip: '0.0005',
  price: '0.0001',
  fee: '0.1',
  budget: '0.002',
  starts: 1800000000,
  minutes: 5,
  id: crypto.randomUUID(),
  nonce: 3,
  retries: 2,
});
const scan = { remaining: 4, price: p.price } as Scan;
it('only chooses an explicitly approved quantity and keeps the buffer', () => {
  expect(chooseOrder(scan, p)).toBe(p);
  expect(chooseOrder({ ...scan, remaining: 3 }, p).quantity).toBe(1);
  expect(
    chooseOrder({ ...scan, limit: 3, mintedByWallet: 1 }, p).quantity,
  ).toBe(1);
  expect(() => chooseOrder({ ...scan, remaining: 1 }, p)).toThrow(/buffer/);
  expect(() => chooseOrder({ ...scan, remaining: undefined }, p)).toThrow(
    /unavailable/,
  );
  expect(() => chooseOrder({ ...scan, remaining: 2, price: '1' }, p)).toThrow(
    /price/,
  );
  expect(() =>
    chooseOrder(
      { ...scan, remaining: 2 },
      { ...p, fallbackQuantity: undefined },
    ),
  ).toThrow(/buffer/);
});
it('keeps alternatives on one nonce with distinct signatures and unchanged gas limits', async () => {
  const a = privateKeyToAccount(('0x' + '01'.repeat(32)) as `0x${string}`);
  const small = alternative(p)!;
  const tx = exactMint(small, a.address);
  expect(tx).toMatchObject({
    chainId: 11155111,
    nonce: 3,
    maxFeePerGas: 100000000n,
    maxPriorityFeePerGas: 500000n,
    value: 100000000000000n,
  });
  const raw = await a.signTransaction(tx);
  expect(await checkSigned(small, a.address, raw)).toBe(keccak256(raw));
  await expect(checkSigned(p, a.address, raw)).rejects.toThrow();
  const enc = seal(raw, binding(small));
  expect(() => open(enc, binding({ ...small, supplyBuffer: 0 }))).toThrow();
});
it('rejects unsafe priority overrides and fallback quantities', () => {
  for (const change of [
    { maxBump: 25 },
    { fallbackQuantity: 3 },
    { quantity: 1 },
    { priority: '0.1' },
    { tip: '0.0001' },
    { fee: '0.00001' },
    { supplyBuffer: -1 },
  ])
    expect(planFields.safeParse({ ...p, ...change }).success).toBe(false);
});
it('counts distinct competing mint transactions and labels uncertain losses', () => {
  const race = raceStats(
    2,
    'own',
    'me',
    [0, 0, 3].map((transactionIndex) => ({
      transactionIndex,
      transactionHash: String(transactionIndex),
      recipient: 'other',
    })),
  );
  expect(race).toEqual({ position: 3, others: 2, ahead: 1, earlierTokens: 2 });
  const j = { status: 'reverted', plan: p, note: '', attempts: 1 };
  expect(outcome(j)).toContain('unconfirmed');
  expect(
    outcome({
      ...j,
      timing: {
        remaining: 4,
        race,
        checks: {},
        preferred: '',
        probes: [],
        validation: 1,
        claim: 2,
        relayWait: 3,
      },
    }),
  ).toContain('Likely lost');
  expect(
    outcome({
      ...j,
      status: 'blocked',
      attempts: 0,
      note: 'Supply buffer reached',
    }),
  ).toBe('Protected skip');
});
