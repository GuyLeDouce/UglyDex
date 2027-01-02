import { expect, it, vi } from 'vitest';
import {
  fresh,
  offers,
  costs,
  summary,
  migrateV42,
  upgradeLedger,
  fees,
  migrateV4,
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
it('starts 40 isolated demo profiles with 345 paid spins and 120 starter symbols', () => {
  const g = fresh();
  expect(g.players).toHaveLength(40);
  expect(g.players.reduce((a, p) => a + p.limit, 0)).toBe(345);
  expect(g.players.every((p) => p.symbols === 3)).toBe(true);
  expect(g.reserve).toBe(startingReserve);
});
it('maps all 1000 outcomes and expected currency per turn exactly', () => {
  for (const [table, expected] of [
    [boosted, 4195],
    [standard, 4107],
    [unlimited, 427.5],
  ] as const) {
    const rolls = Array.from({ length: 1000 }, (_, i) => draw(table, i / 1000));
    expect(table.map((_, i) => rolls.filter((n) => n === i).length)).toEqual(
      table.map((p) => p.weight),
    );
    expect(rolls.reduce((n, i) => n + table[i].value, 0) / 1000).toBe(expected);
  }
});
it('keeps the boost on the first three paid turns, never on free spins', () => {
  const g = fresh(),
    p = g.players[12];
  p.tickets[0] = 1;
  for (let i = 0; i < 2; i++) spin(g, 12, 0, 7);
  expect(p.bonus[0]).toBe(5);
  expect(odds(p, 0)).toBe(standard);
  for (let i = 0; i < 5; i++) spin(g, 12, 0, 8);
  expect(p.symbols).toBe(9);
  expect(p.used).toBe(2);
  expect(p.balance).toBe(126500);
  expect(odds(p, 0)).toBe(boosted);
  spin(g, 12, 0, 2);
  expect(odds(p, 0)).toBe(standard);
  advance(g);
  expect(p.used).toBe(0);
  expect(p.symbols).toBe(9);
  expect(odds(p, 0)).toBe(boosted);
});
it('allows recursive free spins after exhaustion, separates modes and carries progress', () => {
  const g = fresh(),
    p = g.players[0];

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
  for (let i = 0; i < 3; i++) spin(g, 0, 0, 2);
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

it('keeps Classic monthly limits and uses the revised symbol table', () => {
  const g = fresh();
  expect([...new Set(g.players.map((p) => p.limit))]).toEqual([
    3, 6, 9, 12, 15, 18,
  ]);
  expect(g.players.reduce((n, p) => n + fees[0] * p.limit, 0)).toBe(1725000);
  for (const table of [boosted, standard]) {
    expect(
      table.reduce(
        (n, p) => n + (p.kind === 'squig' ? p.weight * p.count : 0),
        0,
      ),
    ).toBe(table === boosted ? 105 : 21);
    expect(
      table
        .filter((p) => p.kind === 'squig')
        .map((p) => [p.level, p.count, p.weight]),
    ).toEqual([
      [2, 1, table === boosted ? 75 : 15],
      [3, 3, table === boosted ? 10 : 2],
    ]);
  }
});
it('credits all three Legendary icons to player and dashboard and preserves leftovers', () => {
  const g = fresh();
  expect(spin(g, 0, 0, 9)).toMatchObject({
    level: 3,
    symbolCount: 3,
    cost: 5000,
  });
  expect(g.players[0].symbols).toBe(6);
  expect(g.stats.modes[0].squigs).toBe(3);
  redeem(g, 0, 0);
  expect(g.players[0].symbols).toBe(1);
  expect(spin(g, 0, 0, 8)).toMatchObject({ level: 2, symbolCount: 1 });
  expect(g.stats.modes[0].squigs).toBe(4);
});
it('guards the doubled jackpot and leaves unlimited mode independent', () => {
  const g = fresh();
  g.reserve = 94999;
  expect(spin(g, 0, 0, 6)).toBeNull();
  expect(spin(g, 0, 1, 1)?.cost).toBe(500);
  g.reserve = 95000;
  expect(spin(g, 0, 0, 6)?.title).toBe('100,000 $CHARM');
  expect(g.reserve).toBe(0);
});
it('keeps earned progress and rounds odd V4 usage up on upgrade', () => {
  const g = fresh();
  for (const p of g.players) p.limit *= 2;
  Object.assign(g.players[0], { used: 3, symbols: 9, bonus: [2, 1] });
  expect(migrateV4(g).players[0]).toMatchObject({
    limit: 3,
    used: 2,
    symbols: 9,
    bonus: [2, 1],
  });
});
it('matches every roll to the displayed risk, including Extreme rarity and symbol awards', () => {
  expect(costs).toEqual([2500, 5000, 10000, 30000]);
  for (const t of [0, 1, 2, 3] as const) {
    for (const table of [offers[t].boosted, offers[t].standard]) {
      const boost = table === offers[t].boosted;
      const outcomes = Array.from(
        { length: 1000 },
        (_, i) => table[draw(table, i / 1000)],
      );
      for (const prize of table) {
        expect(prize.weight).toBeGreaterThan(0);
        expect(outcomes.filter((p) => p === prize)).toHaveLength(prize.weight);
      }
      const info = summary(table, costs[t]);
      expect(info).toMatchObject({
        win: [50, 35, 24, boost ? 15 : 14.2][t],
        loss: [
          boost ? 49 : 49.8,
          boost ? 64 : 64.8,
          boost ? 75 : 75.8,
          boost ? 85 : 85.8,
        ][t],
        maxLoss: [1250, 3500, 6500, 20000][t],
        max: [25000, 100000, 200000, 500000][t],
        free: [2, 6, 8, 10][t],
      });
      expect(outcomes.filter((p) => p.kind === 'squig')).toHaveLength(
        [17, 17, 18, 19][t] * (boost ? 5 : 1),
      );
      if (t === 3) {
        expect(outcomes.every((p) => p.level === 2 || p.level === 3)).toBe(
          true,
        );
        expect(info.legendary).toBe(info.win);
      }
    }
  }
});
it('reserves the full Extreme jackpot and uses Classic for free plays', () => {
  const g = fresh();
  g.reserve = 469999;
  expect(spin(g, 0, 0, 6, 3)).toBeNull();
  g.reserve++;
  expect(spin(g, 0, 0, 6, 3)).toMatchObject({
    cost: 30000,
    level: 3,
    balance: 590000,
  });
  expect(g.reserve).toBe(0);
  g.reserve = startingReserve;
  g.players[0].bonus[0] = 1;
  expect(spin(g, 0, 0, 0, 3)).toMatchObject({ cost: 0, level: 0 });
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 1]);
});
it('keeps V4.2 history and progress separate from risk counts', () => {
  const g = fresh();
  spin(g, 0, 0, 8, 2);
  const p = migrateV42(g).players[0];
  expect(p.history[0].legacyName).toBe('Max');
  expect(p.firstHit).toBe(false);
  expect(p.symbols).toBe(5);
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 0]);
});
it('pays the cash kicker and starter pair once, including across months', () => {
  const g = fresh(),
    p = g.players[0];
  expect(spin(g, 0, 0, 8, 2)).toMatchObject({
    symbolCount: 2,
    balance: 116000,
    cost: 10000,
  });
  expect(p.symbols).toBe(5);
  redeem(g, 0, 0);
  advance(g);
  expect(spin(g, 0, 0, 8, 1)).toMatchObject({
    symbolCount: 1,
    balance: 113500,
    cost: 5000,
  });
  expect(g.stats.modes[0].packages).toEqual([0, 1, 0, 0]);
  expect(p.symbols).toBe(1);
});
it('protects the reserve and never upgrades bonus or unlimited spins', () => {
  const g = fresh(),
    p = g.players[0];
  g.reserve = 189999;
  expect(spin(g, 0, 0, 6, 2)).toBeNull();
  g.reserve = 190000;
  expect(spin(g, 0, 0, 6, 2)?.balance).toBe(310000);
  expect(g.reserve).toBe(0);
  g.reserve = 1000000;
  p.bonus[0] = 1;
  expect(spin(g, 0, 0, 6, 2)).toMatchObject({
    cost: 0,
    title: '100,000 $CHARM',
  });
  expect(spin(g, 0, 1, 4, 2)).toMatchObject({
    cost: 500,
    title: '8,000 $CHARM',
  });
  p.balance = 9999;
  expect(spin(g, 0, 0, 1, 2)).toBeNull();
});
it('upgrades existing demo balances without repeating the welcome award', () => {
  const g = fresh();
  spin(g, 0, 0, 9);
  upgradeLedger(g);
  expect(g.players[0].firstHit).toBe(false);
  expect(g.players[1].firstHit).toBe(true);
});
