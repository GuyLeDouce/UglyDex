import benchmark from '../contracts/agent/benchmark.json';
import { describe, it, expect, vi } from 'vitest';
import { getAddress, keccak256, numberToHex, parseGwei, type Hex } from 'viem';
import { gasQuote, parseDrop } from '@/domain/mission';
import { asDraft, exactMint, planFields, draftFields } from '@/domain/agent';
import { scout, rehearse } from '@/server/agent-scout';
import type { NodeClient } from '@/server/agent-chain';
import queue from '../contracts/agent/queue.json';
// Keep the mock quote independent of live Sepolia congestion.
vi.mock('@/server/agent-market', () => ({ feeMarket: async () => null }));
const wallet = getAddress('0x1111111111111111111111111111111111111111');
const contract = getAddress('0x2222222222222222222222222222222222222222');
const proof = numberToHex(1, { size: 32 });
const codeHash = keccak256(queue.runtime as Hex);
const draft = draftFields.parse({
  method: 'allowlist',
  price: '0',
  contract,
  proof: [proof],
  starts: 1900000000,
  minutes: 5,
  fee: '0.1',
  quantity: 1,
  retries: 1,
  budget: '0.002',
});
function client() {
  return {
    getChainId: async () => 11155111,
    getBlock: async () => ({
      timestamp: 1800000000n,
      baseFeePerGas: 200000n,
      number: 123n,
    }),
    getCode: async () => queue.runtime,
    estimateMaxPriorityFeePerGas: async () => 400000n,
    estimateGas: vi.fn(async () => 150000n),
    call: vi.fn(async () => ({ data: numberToHex(2, { size: 32 }) })),
    readContract: vi.fn(
      async ({ functionName }) =>
        ({
          name: 'Queue Test',
          creator: wallet,
          supportsInterface: true,
          merkleRoot: keccak256((proof + keccak256(wallet).slice(2)) as Hex),
        })[functionName as 'name'],
    ),
  } as unknown as NodeClient;
}
describe('Sepolia mission control', () => {
  it('accepts only addresses and Sepolia explorer links', () => {
    expect(parseDrop(contract)).toBe(contract);
    expect(
      parseDrop('https://sepolia.etherscan.io/address/' + contract + '#code'),
    ).toBe(contract);
    for (const host of [
      'etherscan.io',
      'sepolia.etherscan.io.example.com',
      'evil.test',
    ])
      expect(() =>
        parseDrop('https://' + host + '/address/' + contract),
      ).toThrow();
  });
  it('uses a bounded quote and rejects gas above the cap', () => {
    expect(gasQuote(200000n, 400000n, '0.1')).toEqual({
      fee: '0.0008',
      tip: '0.0004',
    });
    expect(gasQuote(200000n, 400000n, '0.0007').fee).toBe('0.0007');
    expect(() => gasQuote(parseGwei('1'), 1n, '0.1')).toThrow();
  });
  it('recognizes both selectors and verifies the creator proof', async () => {
    const scan = await scout(client(), wallet, contract);
    expect(scan).toMatchObject({
      price: '0',
      methods: ['public', 'allowlist'],
      proof: [proof],
      remaining: 22,
      creator: true,
    });
    await expect(scout(client(), contract, contract)).rejects.toThrow(
      /original/,
    );
  });
  it('blocks the wrong network, non-contract addresses and delegated execution', async () => {
    for (const change of [
      { getChainId: async () => 1 },
      { getCode: async () => '0x' },
      { getCode: async () => '0xf4' },
    ])
      await expect(
        scout({ ...client(), ...change } as NodeClient, wallet, contract),
      ).rejects.toThrow();
  });
  it('simulates exactly the external call and keeps quoted fees within the original cap', async () => {
    const c = client(),
      result = await rehearse(c, wallet, draft, 8, codeHash, true);
    const plan = planFields.parse(result.plan);
    expect(asDraft(plan)).toEqual({ ...draft, fee: '0.0008' });
    const tx = exactMint(plan, wallet);
    expect(tx.maxPriorityFeePerGas).toBe(400000n);
    expect(c.estimateGas).toHaveBeenCalledWith(
      expect.objectContaining({
        account: wallet,
        data: tx.data,
        to: contract,
        value: 0n,
      }),
    );
  });
  it('blocks simulation failure and labels projections separately', async () => {
    const c = client();
    vi.mocked(c.estimateGas).mockRejectedValue(Error('Closed'));
    expect(await rehearse(c, wallet, draft, 8, codeHash, false)).toMatchObject({
      projected: true,
    });
    vi.mocked(c.call).mockRejectedValue(Error('Sold out'));
    await expect(
      rehearse(c, wallet, draft, 8, codeHash, false),
    ).rejects.toThrow(/Simulation failed/);
  });
});
it('starts live wallet and supply reads before the launch block returns and rejects changed code or proof', async () => {
  const { inspectDrop } = await import('@/server/agent-chain');
  const c = client();
  c.getBalance = vi.fn(async () => 10n ** 18n) as NodeClient['getBalance'];
  c.getTransactionCount = vi.fn(async () => 1);
  let release!: (v: { baseFeePerGas: bigint }) => void;
  const head = new Promise<{ baseFeePerGas: bigint }>((resolve) => {
    release = resolve;
  });
  const scan = scout(c, wallet, contract, { head, code: queue.runtime as Hex });
  const checked = inspectDrop(c, wallet, draft, scan);
  expect(c.readContract).toHaveBeenCalledWith(
    expect.objectContaining({ functionName: 'merkleRoot' }),
  );
  expect(c.call).toHaveBeenCalled();
  expect(c.getBalance).toHaveBeenCalled();
  release({ baseFeePerGas: 100n });
  await expect(checked).resolves.toMatchObject({ codeHash, nonce: 1 });
  await expect(
    inspectDrop(c, wallet, { ...draft, proof: [] }, scan),
  ).rejects.toThrow(/Proof/);
  c.getCode = vi.fn(async () => queue.runtime + '00') as NodeClient['getCode'];
  await expect(inspectDrop(c, wallet, draft, scan)).rejects.toThrow(
    /changed contract code/i,
  );
});
it('reuses only pinned Benchmark interface checks and refreshes creator, proof and supply', async () => {
  for (const [runtime, prechecked, live] of [
    [benchmark.runtime, true, false],
    [benchmark.runtime, false, true],
    [queue.runtime, true, true],
  ] as const) {
    const c = client();
    const result = await scout(c, wallet, contract, {
      code: runtime as Hex,
      prechecked,
      head: c.getBlock(),
    });
    const calls = vi
      .mocked(c.readContract)
      .mock.calls.map(([params]) => params.functionName);
    expect(calls.includes('supportsInterface')).toBe(live);
    expect(calls).toContain('creator');
    expect(calls).toContain('merkleRoot');
    expect(result.remaining).toBe(runtime === benchmark.runtime ? 62 : 22);
  }
});
