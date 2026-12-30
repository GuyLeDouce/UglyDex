import { expect, it, vi } from 'vitest';
import { zeroAddress } from 'viem';
import { transfer } from '@/app/admin/wallet/transfer';
import { GET } from '@/app/api/admin/wallet/route';
import { adminActor } from '@/server/admin';
vi.mock('@/server/admin', () => ({ adminActor: vi.fn() }));
const from = '0x1111111111111111111111111111111111111111';
const dest = '0x2222222222222222222222222222222222222222';
const nft = {
  contract: '0x3333333333333333333333333333333333333333',
  type: 'ERC721',
  balance: '2',
  id: '5',
} as const;
it('encodes exact wei', () =>
  expect(transfer(from, dest, '0.000000000000000001').value).toBe(1n));
it('rejects unsafe inputs', () => {
  for (const recipient of [zeroAddress, from, 'bad'])
    expect(() => transfer(from, recipient, '1')).toThrow();
  for (const amount of ['1e5', '0', '-1', '0.0000000000000000001'])
    expect(() => transfer(from, dest, amount)).toThrow();
});
it('only encodes safe NFT transfers', () => {
  expect(transfer(from, dest, '1', nft).data.slice(0, 10)).toBe('0x42842e0e');
  const token = { ...nft, type: 'ERC1155' };
  expect(transfer(from, dest, '2', token).data.slice(0, 10)).toBe('0xf242432a');
  expect(() => transfer(from, dest, '3', token)).toThrow();
  expect(() =>
    transfer(from, dest, '1', { ...token, type: 'UNKNOWN' }),
  ).toThrow();
});
it('denies anonymous and work sessions', async () => {
  for (const actor of [null, 'work:abc']) {
    vi.mocked(adminActor).mockResolvedValueOnce(actor);
    expect(
      (await GET(new Request('https://uglydex.com/api/admin/wallet'))).status,
    ).toBe(404);
  }
});
