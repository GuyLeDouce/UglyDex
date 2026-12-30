import { expect, it, vi } from 'vitest';
import { parseGwei, keccak256, type Hex } from 'viem';
import {
  bump,
  checkpoint,
  modes,
  gasQuote,
  risk,
  type Scan,
} from '@/domain/mission';
import { asDraft, planFields, exactMint, checkCost } from '@/domain/agent';
import { validateTerms } from '@/server/agent-scout';
import { sepoliaClient } from '@/server/agent-chain';
import queue from '../contracts/agent/queue.json';
const p = planFields.parse({
  id: crypto.randomUUID(),
  method: 'public',
  contract: '0x1111111111111111111111111111111111111111',
  price: '0',
  starts: 1900000000,
  minutes: 5,
  fee: '0.1',
  tip: '0.0001',
  quantity: 1,
  nonce: 8,
  retries: 1,
  budget: '0.002',
  codeHash: keccak256(queue.runtime as Hex),
});
const s: Scan = {
  ...p,
  source: 'Ugly Labs',
  name: 'Race',
  methods: ['public'],
  warnings: [],
  codeHash: p.codeHash!,
};
it('keeps the selected ceiling across a cheap quote and a later Rush spike', () => {
  const signed = { ...p, fee: '0.00005041', tip: '0.00001' };
  const saved = asDraft(signed, '0.1');
  expect(saved.fee).toBe('0.1');
  expect(saved).not.toHaveProperty('tip');
  expect(asDraft(signed).fee).toBe(signed.fee);
  expect(() => gasQuote(173353n, 5000n, signed.fee, 'Ugly Rush')).toThrow();
  expect(gasQuote(173353n, 5000n, saved.fee, 'Ugly Rush').fee).toBe(
    '0.000530059',
  );
});
it('schedules every remaining preflight once', () => {
  const start = p.starts * 1000;
  let now = start - 90000000;
  for (const t of [86400, 3600, 600, 60, 15]) {
    expect(checkpoint(start, now)?.getTime()).toBe(start - t * 1000);
    now = start - t * 1000;
  }
  expect(checkpoint(start, now)).toBeNull();
});
it('quotes four ordered strategies inside the selected hard cap', () => {
  const quotes = modes.map((mode) =>
    parseGwei(gasQuote(100000n, 20000n, '0.01', mode).fee),
  );
  expect(quotes).toEqual([110000n, 220000n, 340000n, 10000000n]);
  for (const mode of modes)
    expect(() => gasQuote(100n, 1n, '0.0000001', mode)).toThrow();
});
it('only raises the two fee fields and preserves the exact transaction intent', () => {
  const raised = planFields.parse(bump(p));
  const before = exactMint(p, p.contract);
  expect(exactMint(raised, p.contract)).toEqual({
    ...before,
    maxFeePerGas: 125000000n,
    maxPriorityFeePerGas: 125000n,
  });
  expect(() => checkCost(raised, '0.00016')).toThrow();
  expect(() => bump({ ...p, tip: '0.001' })).toThrow();
});
it('checks price, wallet allowance, phase-specific timing and supply', () => {
  for (const update of [
    { price: '0.01' },
    { limit: 1, mintedByWallet: 1 },
    { remaining: 0 },
    { opens: p.starts + 1 },
    { closes: p.starts + 100 },
  ])
    expect(() => validateTerms({ ...s, ...update }, p)).toThrow();
  const wl = { ...p, method: 'allowlist' as const, proof: [] };
  validateTerms(
    {
      ...s,
      price: '0.02',
      wlPrice: '0',
      opens: p.starts + 500,
      wlStart: p.starts,
    },
    wl,
  );
  expect(() => validateTerms({ ...s, eligible: false }, wl)).toThrow();
  expect(risk(s)).toBe('Low risk');
  expect(risk({ ...s, remaining: 0 })).toBe('Blocked');
  expect(risk({ ...s, source: 'External' })).toBe('Caution');
  expect(risk({ ...s, price: undefined })).toBe('High risk');
});
it('falls back when the primary Sepolia provider goes offline', async () => {
  vi.stubEnv('WALLET_ALCHEMY_KEY', '');
  const request = vi.fn(async (url: string, opts: RequestInit) => {
    if (String(url).includes('publicnode')) throw Error('offline');
    const batch = JSON.parse(String(opts.body));
    return Response.json(
      batch.map((r: { id: number }) => ({
        id: r.id,
        jsonrpc: '2.0',
        result: '0xaa36a7',
      })),
    );
  });
  vi.stubGlobal('fetch', request);
  try {
    expect(await sepoliaClient().getChainId()).toBe(11155111);
    expect(request.mock.calls.length).toBe(2);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
