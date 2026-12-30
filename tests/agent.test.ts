import { expect, it, vi } from 'vitest';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { keccak256 } from 'viem';
import { POST } from '@/app/api/admin/agent/route';
import { adminActor } from '@/server/admin';
import { checkSigned, seal, open } from '@/server/agent-guard';
import { exactMint, planFields, checkCost } from '@/domain/agent';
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
