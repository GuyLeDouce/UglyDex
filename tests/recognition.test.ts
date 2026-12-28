import { describe, it, expect, vi } from 'vitest';
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  keccak256,
  numberToHex,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import {
  assertSigner,
  batches,
  deliveryMask,
  countBits,
  feeInputs,
  parseFeeCap,
  parseFeeCaps,
  feeQuote,
  feeLimits,
  FIRST_CUTOFF,
  validateList,
} from '@/domain/recognition';
import {
  registerData,
  deliverData,
  readBaseFee,
  readFeeCaps,
  saveFeeCaps,
} from '@/app/admin/recognition/wallet';
import { mainnet } from 'viem/chains';
import artifact from '../contracts/recognition/SquigsRecognition.json';

const recipients = Array.from(
  { length: 788 },
  (_, index) => numberToHex(index + 10000, { size: 20 }) as Address,
);
const snapshot = {
  tokenCount: 4444,
  excluded: 21,
  contracts: [recipients[12]],
  recipients,
  cutoff: FIRST_CUTOFF,
  timestamp: FIRST_CUTOFF - 1,
  blockHash: numberToHex(100, { size: 32 }),
  blockNumber: 100,
};
const plan = { snapshot, cutoff: FIRST_CUTOFF, id: 1n, uri: 'ipfs://example' };
const parts = batches(recipients);
const decode = (data: Hex) => decodeFunctionData({ abi: artifact.abi, data });

describe('Recognition manager', () => {
  it('uses the exclusive Toronto midnight cutoff and rejects previews, incomplete scans and invalid recipients', () => {
    expect(new Date(FIRST_CUTOFF * 1000).toISOString()).toBe(
      '2027-01-01T05:00:00.000Z',
    );
    validateList(snapshot, FIRST_CUTOFF);
    for (const patch of [
      { cutoff: null },
      { timestamp: FIRST_CUTOFF },
      { tokenCount: 4443 },
      { excluded: 4000 },
      { recipients: [zeroAddress] },
      { recipients: [...recipients, recipients[0]] },
      { contracts: [zeroAddress] },
    ]) {
      expect(() =>
        validateList({ ...snapshot, ...patch }, FIRST_CUTOFF),
      ).toThrow();
    }
  });
  it('encodes a registration and deliveries with the deployed contract ABI', () => {
    expect(keccak256(artifact.deployedBytecode as Hex)).toBe(
      artifact.runtimeHash,
    );
    expect(parts).toHaveLength(8);
    expect(parts[7].list).toHaveLength(88);
    expect(
      decode(registerData(plan, numberToHex(888, { size: 20 }))),
    ).toMatchObject({
      functionName: 'register',
      args: [1n, plan.uri, 788n, parts.map((p) => p.hash)],
    });
    expect(() => registerData(plan, recipients[0])).toThrow();
    expect(
      decode(deliverData(1n, 0, parts[0], parts[0].full)).functionName,
    ).toBe('distribute');
    const subset = decode(deliverData(1n, 0, parts[0], 3n));
    expect(subset.functionName).toBe('distributeSubset');
    expect(subset.args?.[2]).toHaveLength(100);
    expect(subset.args?.[3]).toBe(3n);
  });
  it('never selects confirmed or held positions, and preserves the final short batch', () => {
    const last = parts[7];
    const mask = deliveryMask(last.list, 3n, new Set([last.list[87]]));
    expect(countBits(mask)).toBe(85);
    expect(mask & 3n).toBe(0n);
    expect(deliveryMask(last.list, mask | 3n, new Set())).toBe(1n << 87n);
    expect(() => deliverData(1n, 7, last, 0n)).toThrow();
    expect(() => deliverData(1n, 7, last, 1n << 88n)).toThrow();
  });
  it('blocks unknown wallets, excessive estimates and fee spikes', () => {
    expect(() => assertSigner(zeroAddress)).toThrow();
    expect(() => assertSigner('')).toThrow();
    expect(feeLimits(1_998_000_000n, 5_000_000n, 2_000_000_000n)).toEqual({
      gas: 6_000_000n,
      maxFeePerGas: 2_000_000_000n,
      maxPriorityFeePerGas: 2_000_000n,
    });
    expect(() => feeLimits(1_998_000_001n, 9000n, 2_000_000_000n)).toThrow(
      '2 gwei',
    );
    expect(() => feeLimits(100n, 7000000n, 2_000_000_000n)).toThrow();
    expect(() => feeLimits(null, 100n, 2_000_000_000n)).toThrow(
      'Could not read',
    );
  });
  it('quotes the full base fee plus tip and respects the cap down to one wei', () => {
    expect(feeQuote(1_998_000_000n, 2_000_000_000n)).toEqual({
      base: '1.998',
      tip: '0.002',
      total: '2',
      withinCap: true,
    });
    expect(feeQuote(1_998_000_001n, 2_000_000_000n)).toMatchObject({
      total: '2.000000001',
      withinCap: false,
    });
    expect(() => feeLimits(2_269_825_528n, 100n, 2_000_000_000n)).toThrow(
      '2.271825528 gwei',
    );
  });
  it('keeps an above-cap quote without falling back to fee history', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ baseFeePerGas: numberToHex(2_269_825_528n) });
    const client = createPublicClient({
      chain: mainnet,
      transport: custom({ request }, { retryCount: 0 }),
    });
    expect(await readBaseFee(client)).toBe(2_269_825_528n);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'eth_getBlockByNumber',
      params: ['latest', false],
    });
  });
  it('uses the latest fee from history when a wallet omits it, and pauses if both reads fail', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        oldestBlock: '0x12',
        baseFeePerGas: [numberToHex(1_999_000_000n), numberToHex(160_000_000n)],
        gasUsedRatio: [0.5],
      })
      .mockRejectedValue(new Error('unavailable'));
    const client = createPublicClient({
      chain: mainnet,
      transport: custom({ request }, { retryCount: 0 }),
    });
    const base = await readBaseFee(client);
    expect(base).toBe(1_999_000_000n);
    expect(() => feeLimits(base, 100n, 2_000_000_000n)).toThrow('2.001 gwei');
    expect(request.mock.calls[1][0]).toMatchObject({
      method: 'eth_feeHistory',
      params: ['0x1', 'latest', []],
    });
    expect(await readBaseFee(client)).toBeNull();
  });
});

describe('Recognition gas caps', () => {
  it.each([
    '',
    ' ',
    '.',
    '0',
    '-1',
    '+2',
    '1e2',
    '1,1',
    '2 gwei',
    'NaN',
    'Infinity',
    '0.002',
    '0.00001',
    '0.0999999999',
    '2.',
    '9'.repeat(80),
  ])('rejects an invalid, too low or imprecise cap %s', (value) => {
    expect(parseFeeCap(value)).toBeNull();
    expect(parseFeeCaps({ deployment: '2', airdrop: value })).toBeNull();
  });
  it('uses exact integer wei and allows independent values above and below the default', () => {
    expect(parseFeeCap('0.002000001')).toBe(2_000_001n);
    const caps = parseFeeCaps({ deployment: '3.250', airdrop: '.15' })!;
    expect(caps).toEqual({ deployment: 3_250_000_000n, airdrop: 150_000_000n });
    expect(feeInputs(caps)).toEqual({ deployment: '3.25', airdrop: '0.15' });
    expect(
      feeLimits(3_248_000_000n, 2_000_000n, caps.deployment).maxFeePerGas,
    ).toBe(3_250_000_000n);
    expect(feeQuote(148_000_000n, caps.airdrop).withinCap).toBe(true);
    expect(feeLimits(148_000_000n, 5_000_000n, caps.airdrop)).toEqual({
      gas: 6_000_000n,
      maxFeePerGas: 150_000_000n,
      maxPriorityFeePerGas: 2_000_000n,
    });
    expect(() => feeLimits(148_000_001n, 5_000_000n, caps.airdrop)).toThrow(
      'Your cap is 0.15 gwei',
    );
    expect(() => feeLimits(100n, 5_000_000n, 1n)).toThrow('Invalid gas cap');
  });
  it('restores both caps together and fails closed on corrupt browser settings', () => {
    let value: string | null = null;
    vi.stubGlobal('localStorage', {
      getItem: () => value,
      setItem: (_key: string, data: string) => {
        value = data;
      },
    });
    try {
      expect(readFeeCaps()).toEqual({
        deployment: 2_000_000_000n,
        airdrop: 2_000_000_000n,
      });
      const a = { deployment: 3_500_000_000n, airdrop: 75_000_001n };
      saveFeeCaps(a);
      expect(readFeeCaps()).toEqual(a);
      expect(() => saveFeeCaps({ ...a, airdrop: 0n })).toThrow();
      expect(readFeeCaps()).toEqual(a);
      for (value of [
        '{',
        'null',
        '{}',
        '{"deployment":"5"}',
        '{"deployment":1,"airdrop":"0.15"}',
      ])
        expect(readFeeCaps()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
