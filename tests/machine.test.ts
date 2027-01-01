import { expect, it, vi } from 'vitest';
import {
  fresh,
  spin,
  draw,
  boosted,
  standard,
  unlimited,
  odds,
  inventory,
  redeem,
  advance,
  restock,
  simulate,
  startingReserve,
} from '@/app/admin/machine/demo';
it('denies non-admin visitors before reading assets', async () => {
  vi.doMock('@/server/admin', () => ({ adminActor: async () => null }));
  vi.doMock('next/navigation', () => ({
    notFound: () => {
      throw Error('not found');
    },
  }));
  const { default: Preview } = await import('@/app/admin/machine/page');
  await expect(Preview()).rejects.toThrow('not found');
});
it('starts 40 isolated demo profiles with 690 paid spins and 120 starter symbols', () => {
  const g = fresh();
  expect(g.players).toHaveLength(40);
  expect(g.players.reduce((a, p) => a + p.limit, 0)).toBe(690);
  expect(g.players.every((p) => p.symbols === 3)).toBe(true);
  expect(g.reserve).toBe(startingReserve);
});
it('maps all 1000 outcomes and expected currency per turn exactly', () => {
  for (const [table, expected] of [
    [boosted, 2012],
    [standard, 2032],
    [unlimited, 427.5],
  ] as const) {
    const rolls = Array.from({ length: 1000 }, (_, i) => draw(table, i / 1000));
    expect(table.map((_, i) => rolls.filter((n) => n === i).length)).toEqual(
      table.map((p) => p.weight),
    );
    expect(rolls.reduce((n, i) => n + table[i].value, 0) / 1000).toBe(expected);
  }
});
it('keeps the boost on the first six paid turns, never on free spins', () => {
  const g = fresh(),
    p = g.players[12];
  for (let i = 0; i < 3; i++) spin(g, 12, 0, 7);
  expect(p.bonus[0]).toBe(5);
  expect(odds(p, 0)).toBe(standard);
  for (let i = 0; i < 5; i++) spin(g, 12, 0, 8);
  expect(p.symbols).toBe(8);
  expect(p.used).toBe(3);
  expect(p.balance).toBe(112500);
  for (let i = 0; i < 3; i++) {
    expect(odds(p, 0)).toBe(boosted);
    spin(g, 12, 0, 2);
  }
  expect(odds(p, 0)).toBe(standard);
  advance(g);
  expect(p.used).toBe(0);
  expect(p.symbols).toBe(8);
  expect(odds(p, 0)).toBe(boosted);
});
it('allows recursive free spins after exhaustion, separates modes and carries progress', () => {
  const g = fresh(),
    p = g.players[0];
  for (let i = 0; i < 3; i++) spin(g, 0, 0, 2);
  for (let i = 0; i < 6; i++) spin(g, 0, 0, 7);
  expect(p.bonus).toEqual([7, 0]);
  for (let i = 0; i < 2; i++) spin(g, 0, 1, 5);
  expect(p.tickets).toEqual([0, 2]);
  advance(g);
  spin(g, 0, 1, 5);
  expect(p.bonus).toEqual([7, 5]);
  expect(p.symbols).toBe(3);
  expect(g.previous[0].modes[0].free).toBe(3);
});
it('rejects turns beyond limits and protects balance and reserve', () => {
  const g = fresh();
  for (let i = 0; i < 6; i++) spin(g, 0, 0, 2);
  expect(spin(g, 0, 0)).toBeNull();
  for (let i = 0; i < 1000; i++) expect(spin(g, 0, 1, 1)?.cost).toBe(500);
  g.players[0].balance = 499;
  expect(spin(g, 0, 1)).toBeNull();
  g.reserve = 0;
  expect(spin(g, 1, 0)).toBeNull();
});
it('enforces the shared cap, all four brackets, no stock no debit, and no automatic restock', () => {
  const g = fresh();
  expect([0, 1, 2, 3].map((b) => inventory(g, b).length)).toEqual([4, 4, 1, 0]);
  g.players[0].symbols = 22;
  expect(redeem(g, 0, 3)).toBeNull();
  expect(g.players[0].symbols).toBe(22);
  restock(g, 3);
  expect(redeem(g, 0, 3)?.title).toContain('DEMO');
  expect(g.players[0].symbols).toBe(2);
  for (let i = 1; i <= 3; i++) {
    g.players[i].symbols = i * 5;
    expect(redeem(g, i, i - 1)).toBeTruthy();
  }
  g.players[5].symbols = 7;
  expect(redeem(g, 5, 0)).toBeNull();
  expect(g.players[5].symbols).toBe(7);
  advance(g);
  expect(g.stock).toHaveLength(6);
  redeem(g, 5, 0);
  expect(g.players[5].symbols).toBe(2);
});
it('reconciles the community ledger across months', () => {
  const g = fresh();
  for (let i = 0; i < 3; i++) {
    simulate(g);
    expect(g.stats.redeemed).toBeLessThanOrEqual(4);
    expect(g.players.reduce((a, p) => a + p.balance, g.reserve)).toBe(
      40 * 120000 + startingReserve,
    );
    expect(g.stats.modes[0].paid).toBe(
      g.players.reduce((a, p) => a + p.used, 0),
    );
    advance(g);
  }
});
