import { expect, it, vi } from 'vitest';
import { draw, prizes, spin, fresh } from '@/app/admin/machine/demo';
it('maps every Model B roll exactly once', () => {
  const rolls = Array.from({ length: 1000 }, (_, i) => draw(i / 1000));
  expect(prizes.map((_, i) => rolls.filter((r) => r === i).length)).toEqual([
    350, 300, 150, 110, 50, 20, 15, 4, 1,
  ]);
});
it('allows a chain of free respins after the last paid play', () => {
  const first = spin(fresh(1), 2)!.next;
  expect(first.left).toBe(0);
  const second = spin(first, 2)!.next;
  const third = spin(second, 0)!.next;
  expect(third.balance).toBe(110000);
  expect(spin(third, 1)).toBeNull();
});
it('awards 3 + 1 unique demo NFTs and substitutes currency after exhaustion', () => {
  let game = fresh();
  const items = [6, 6, 6, 8, 6, 8].map((index) => {
    const r = spin(game, index, 0)!;
    game = r.next;
    return r.token;
  });
  expect(items).toEqual([1264, 1700, 1994, 88, undefined, undefined]);
  expect(game.stock).toEqual([]);
  expect(game.balance).toBe(380000);
  expect(fresh().stock).toHaveLength(4);
});
it('rejects a missing admin before loading art', async () => {
  vi.doMock('@/server/admin', () => ({ adminActor: async () => null }));
  vi.doMock('next/navigation', () => ({
    notFound: () => {
      throw Error('not found');
    },
  }));
  const { default: Preview } = await import('@/app/admin/machine/page');
  await expect(Preview()).rejects.toThrow('not found');
});
