import { expect, it, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  keccak256,
  numberToHex,
  concatHex,
  parseEther,
  toFunctionSelector,
  encodeAbiParameters,
} from 'viem';
import { POST } from '@/app/api/admin/agent/route';
import { adminActor } from '@/server/admin';
import { checkSigned, seal, open } from '@/server/agent-guard';
import {
  exactMint,
  planFields,
  checkCost,
  nextOrder,
  validProof,
  expires,
  methods,
} from '@/domain/agent';
vi.mock('@/server/admin', () => ({ adminActor: vi.fn() }));
vi.mock('@/server/auth', () => ({ authHash: () => 'aa'.repeat(32) }));
const a = privateKeyToAccount(generatePrivateKey());
const p = planFields.parse({
  id: crypto.randomUUID(),
  contract: '0x1111111111111111111111111111111111111111',
  starts: 1800000000,
  minutes: 10,
  quantity: 2,
  price: '0.0001',
  budget: '0.005',
  fee: '2',
  nonce: 1,
  retries: 2,
});
it('binds one signature to one Sepolia order', async () => {
  const tx = exactMint(p, a.address);
  const raw = await a.signTransaction(tx);
  expect(await checkSigned(p, a.address, raw)).toBe(keccak256(raw));
  for (const change of [
    { starts: p.starts + 1 },
    { quantity: 1 },
    { nonce: 2 },
    { fee: '1' },
    { retries: 3 },
    { id: crypto.randomUUID() },
  ])
    await expect(
      checkSigned({ ...p, ...change }, a.address, raw),
    ).rejects.toThrow();
  await expect(
    checkSigned(p, a.address, await a.signTransaction({ ...tx, chainId: 1 })),
  ).rejects.toThrow();
  const blob = seal(raw, p.id);
  expect(open(blob, p.id)).toBe(raw);
  expect(() => open(blob, 'other')).toThrow();
});
it('enforces both ceilings and limits', () => {
  expect(() => checkCost(p, '0.001')).toThrow();
  expect(() => checkCost({ ...p, budget: '0.001' }, '0.005')).toThrow();
  for (const change of [
    { price: '1' },
    { minutes: 61 },
    { fee: '11' },
    { quantity: 4 },
    { budget: '0.03' },
    { chainId: 1 },
  ])
    expect(planFields.safeParse({ ...p, ...change }).success).toBe(false);
});
it('denies anonymous and work sessions', async () => {
  for (const actor of [null, 'work:abc']) {
    vi.mocked(adminActor).mockResolvedValueOnce(actor);
    expect(
      (
        await POST(
          new Request('https://uglydex.com/api/admin/agent', {
            method: 'POST',
          }),
        )
      ).status,
    ).toBe(404);
  }
});
it('reserves chronological nonce slots and enforces total queue cost', () => {
  const next = { ...p, starts: expires(p) };
  expect(nextOrder([p], next, 1, parseEther('1'))).toBe(2);
  expect(() => nextOrder([p], p, 1, parseEther('1'))).toThrow(/time order/);
  expect(() => nextOrder([p], next, 2, parseEther('1'))).toThrow(/nonce/);
  expect(() => nextOrder([p], next, 1, parseEther('0.005'))).toThrow(/balance/);
  expect(() =>
    nextOrder(
      [p],
      { ...next, fee: '10', quantity: 3, price: '0.001' },
      1,
      parseEther('1'),
    ),
  ).toThrow(/limit/);
  expect(() => nextOrder(Array(5).fill(p), next, 1, parseEther('1'))).toThrow(
    /full/,
  );
});
it('checks address and sorted Merkle siblings for packed and standard leaves', () => {
  const sibling = numberToHex(1, { size: 32 });
  for (const leaf of [
    keccak256(a.address),
    keccak256(
      keccak256(encodeAbiParameters([{ type: 'address' }], [a.address])),
    ),
  ]) {
    const root = keccak256(concatHex([sibling, leaf]));
    expect(validProof(a.address, [sibling], root)).toBe(true);
    expect(validProof(p.contract, [sibling], root)).toBe(false);
    expect(validProof(a.address, [], root)).toBe(false);
  }
});
it('restricts external calldata to fixed mint selectors and binds proof and amount', async () => {
  for (const method of ['public', 'allowlist', 'proof'] as const) {
    const order = planFields.parse({
      ...p,
      method,
      codeHash: keccak256('0x12'),
      proof: method === 'public' ? undefined : [numberToHex(1, { size: 32 })],
      price: '0',
    });
    const tx = exactMint(order, a.address);
    expect(tx.data.slice(0, 10)).toBe(toFunctionSelector(methods[method]));
    const raw = await a.signTransaction(tx);
    expect(await checkSigned(order, a.address, raw)).toBe(keccak256(raw));
    await expect(
      checkSigned({ ...order, price: '0.001' }, a.address, raw),
    ).rejects.toThrow();
    if (method !== 'public')
      await expect(
        checkSigned({ ...order, proof: [] }, a.address, raw),
      ).rejects.toThrow();
  }
  for (const change of [
    { method: 'approve' },
    { method: 'public' },
    { method: 'proof', proof: ['0x12'] },
    { data: '0x1234' },
  ])
    expect(planFields.safeParse({ ...p, ...change }).success).toBe(false);
});
