import { expect, it, vi } from 'vitest';
import {
  draw,
  prizes,
  spin,
  fresh,
  charmPrizes,
  spinCharm,
} from '@/app/admin/machine/demo';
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
it('keeps monthly stock, pending respins and limits intact across unlimited 500 turns', () => {
  const start = spin(fresh(1), 2)!.next;
  let g = start;
  for (let n = 0; n < 1000; n++) {
    const result = spinCharm(g, 1)!;
    expect(result.cost).toBe(500);
    expect(result.token).toBeUndefined();
    g = result.next;
  }
  expect(g).toEqual(start);
  expect(spin(g, 6)!.cost).toBe(0);
  expect(spinCharm({ ...g, balance: 499 }, 4)).toBeNull();
  expect(spinCharm({ ...g, balance: 500 }, 0)!.next.balance).toBe(100);
});
it('resolves only currency at the displayed odds', () => {
  const rolls = Array.from({ length: 1000 }, (_, i) =>
    draw(i / 1000, charmPrizes),
  );
  expect(
    charmPrizes.map((_, i) => rolls.filter((r) => r === i).length),
  ).toEqual([450, 300, 200, 45, 5]);
  expect(rolls.reduce((sum, i) => sum + spinCharm(fresh(), i)!.value, 0)).toBe(
    475000,
  );
});
