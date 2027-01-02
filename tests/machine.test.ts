import { expect, it, vi } from 'vitest';
import {
  fresh,
  migrateV45,
  convert,
  rates,
  liability,
  settle,
  request,
  migrateV43,
  creditIncome,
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
it('starts 40 isolated demo profiles with 345 paid spins and zero symbols', () => {
  const g = fresh();
  expect(g.players).toHaveLength(40);
  expect(g.players.reduce((a, p) => a + p.limit, 0)).toBe(345);
  expect(g.players.every((p) => p.symbols === 0)).toBe(true);
  expect(g.reserve).toBe(startingReserve);
});
it('maps each exact bundle interval without rounding rare drops away', () => {
  for (const table of [
    unlimited,
    ...offers.flatMap((o) => [o.boosted, o.standard]),
  ]) {
    let offset = 0;
    for (const [i, p] of table.entries()) {
      expect(p.weight).toBeGreaterThan(0);
      expect(draw(table, (offset + 0.5) / 1e6)).toBe(i);
      offset += p.weight;
      expect(draw(table, (offset - 0.5) / 1e6)).toBe(i);
      expect(p.count + p.tickets + p.value).toBeGreaterThan(0);
    }
    expect(offset).toBe(1e6);
  }
  expect(unlimited.every((p) => !p.count)).toBe(true);
  expect((summary(standard, 5000).expectedTickets * 5) / 3).toBeLessThan(1);
});
it('keeps the boost on the first three paid turns, never on free spins', () => {
  const g = fresh(),
    p = g.players[12];
  p.tickets[0] = 1;
  for (let i = 0; i < 2; i++) spin(g, 12, 0, 9);
  expect(p.bonus[0]).toBe(5);
  expect(odds(p, 0)).toBe(standard);
  for (let i = 0; i < 5; i++) spin(g, 12, 0, 19);
  expect(p.symbols).toBe(6);
  expect(p.used).toBe(2);
  expect(p.balance).toBe(124000);
  expect(odds(p, 0)).toBe(boosted);
  spin(g, 12, 0, 2);
  expect(odds(p, 0)).toBe(standard);
  advance(g);
  expect(p.used).toBe(0);
  expect(p.symbols).toBe(6);
  expect(odds(p, 0)).toBe(boosted);
});
it('allows recursive free spins after exhaustion, separates modes and carries progress', () => {
  const g = fresh(),
    p = g.players[0];

  for (let i = 0; i < 6; i++) spin(g, 0, 0, 9);
  expect(p.bonus).toEqual([7, 0]);
  for (let i = 0; i < 2; i++) spin(g, 0, 1, 5);
  expect(p.tickets).toEqual([0, 2]);
  advance(g);
  spin(g, 0, 1, 5);
  expect(p.bonus).toEqual([7, 5]);
  expect(p.symbols).toBe(0);
  expect(g.previous[0].modes[0].free).toBe(3);
});
it('rejects turns beyond limits and protects balance and reserve', () => {
  const g = fresh();
  for (let i = 0; i < 3; i++) spin(g, 0, 0, 0);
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
    for (const [level, weights] of [
      [700, 240, 20, 20, 15, 5],
      [320, 370, 50, 130, 25, 35, 35, 25, 10],
      [150, 200, 100, 150, 200, 100, 50, 30, 20],
      [200, 250, 200, 150, 100, 50, 30, 15, 5],
    ].entries()) {
      const entries = table.filter((p) => p.level === level);
      const total = entries.reduce((n, p) => n + p.weight, 0);
      expect(entries.map((p) => (p.weight * 1000) / total)).toEqual(weights);
    }
  }
});
it('credits all three Legendary icons to player and dashboard and preserves leftovers', () => {
  const g = fresh();
  g.players[0].symbols = 3;
  expect(spin(g, 0, 0, 27)).toMatchObject({
    level: 3,
    symbolCount: 3,
    cost: 5000,
  });
  expect(g.players[0].symbols).toBe(6);
  expect(g.stats.modes[0].squigs).toBe(3);
  redeem(g, 0, 0);
  expect(g.players[0].symbols).toBe(1);
  expect(spin(g, 0, 0, 19)).toMatchObject({ level: 2, symbolCount: 1 });
  expect(g.stats.modes[0].squigs).toBe(4);
});
it('guards the doubled jackpot and leaves unlimited mode independent', () => {
  const g = fresh();
  g.reserve = 94999;
  expect(spin(g, 0, 0, 32)).toBeNull();
  expect(spin(g, 0, 1, 1)?.cost).toBe(500);
  g.reserve = 95000;
  expect(spin(g, 0, 0, 32)?.bundle?.value).toBe(100000);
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
it('commits one jackpot with multiple FREE crossings and ten exchangeable symbols', () => {
  const g = fresh(),
    p = g.players[0];
  p.tickets[0] = 2;
  const rng = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    const result = spin(g, 0, 0, 32);
    expect(result?.bundle).toMatchObject({
      spins: 10,
      tickets: 5,
      value: 100000,
      count: 10,

      jackpot: true,
      startTickets: 2,
    });
    expect(p).toMatchObject({
      balance: 215000,
      symbols: 10,
      bonus: [10, 0],
      tickets: [1, 0],
      used: 1,
    });
    expect(g.stats.modes[0]).toMatchObject({
      tickets: 5,
      squigs: 10,
      paid: 1,
      outflow: 100000,
    });
    expect(p.history).toHaveLength(1);
  } finally {
    rng.mockRestore();
  }
});
it('settles every bundle in every mode with no separate bonus draw', () => {
  for (const t of [0, 1, 2, 3, 4] as const)
    for (const boost of [true, false]) {
      const table = boost ? offers[t].boosted : offers[t].standard;
      for (const [i, p] of table.entries()) {
        const g = fresh(),
          player = g.players[39];
        player.firstHit = false;
        player.used = boost ? 0 : 3;
        const r = spin(g, 39, 0, i, t)!;
        expect(r.bundle).toMatchObject({
          count: p.count,
          value: p.value,
          tickets: p.tickets,
        });
        expect(player.symbols).toBe(p.count);
        expect(player.tickets[0]).toBe(p.tickets % 3);
        expect(player.balance).toBe(120000 - costs[t] + p.value);
        expect(g.reserve + player.balance).toBe(1120000);
      }
    }
});
it('limits Extreme to once a month, pays exact counts, and combines a ticket and symbol', () => {
  const g = fresh(),
    p = g.players[39];
  for (const [i, n] of [1, 1, 1, 2, 3, 5, 10].entries()) {
    advance(g);
    p.bonus[0] = 0;
    p.balance = 120000;
    expect(spin(g, 39, 0, i, 3)).toMatchObject({ cost: 30000, symbolCount: n });
    while (p.bonus[0]) expect(spin(g, 39, 0, 0, 3)?.cost).toBe(0);
    expect(spin(g, 39, 0, i, 3)).toBeNull();
    expect(p.symbols).toBe([1, 2, 3, 5, 8, 13, 23][i]);
  }
  expect(p.tickets[0]).toBe(2);
  p.bonus[0] = 1;
  expect(spin(g, 39, 0, 0, 3)).toMatchObject({ cost: 0, level: 0 });
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 1, 0]);
});
it('lets boosted, first-hit and free symbols fund a single exchange', () => {
  const g = fresh(),
    p = g.players[0];
  expect(convert(g, 0, 0)).toBeNull();
  expect(spin(g, 0, 0, 19, 4)?.symbolCount).toBe(2);
  p.bonus[0] = 1;
  expect(spin(g, 0, 0, 19)?.symbolCount).toBe(1);
  advance(g);
  expect(convert(g, 0, 1)?.title).toBe('+17,500 $CHARM');
  expect(p.symbols).toBe(0);
  expect(convert(g, 0, 0)).toBeNull();
});
it('removes only unspent grants, fixes pending counters and keeps earned balances', () => {
  const g = fresh();
  for (const p of g.players) Object.assign(p, { symbols: 3, protected: 3 });
  spin(g, 0, 0, 19);
  Object.assign(g.players[0], { protected: 5, request: 0 });
  Object.assign(g.players[1], { protected: 4, symbols: 4, redemptions: 1 });
  migrateV45(g);
  expect(g.players[0]).toMatchObject({ symbols: 2, request: -1 });
  expect(g.players[0].history[0].bundle?.startSymbols).toBe(0);
  expect(g.players[1].symbols).toBe(4);
  expect(g.players[2].symbols).toBe(0);
  expect(convert(g, 1, 1)?.title).toBe('+17,500 $CHARM');
});
it('improves cash and symbol hit rates over V4.5 while budgeting for recursive spins and exchanges', () => {
  const oldWin = [14.289, 12.374, 9.301, 0, 3.834],
    oldSymbol = [3.84, 3.815, 4.2, 100, 0.965];
  const value = (table: typeof standard) =>
    table.reduce(
      (v, p) => v + (p.weight * (p.value + 7500 * p.count)) / 1e6,
      0,
    );
  const free =
    value(standard) / (1 - (summary(standard, 0).expectedTickets * 5) / 3);
  offers.forEach((offer, i) => {
    for (const table of [offer.standard, offer.boosted]) {
      const s = summary(table, costs[i]);
      if (i !== 3) {
        expect(s.win).toBeGreaterThan(oldWin[i]);
        expect(s.symbol).toBeGreaterThan(oldSymbol[i]);
      } else expect(s.symbol).toBe(100);
      expect(value(table) + ((s.expectedTickets * 5) / 3) * free).toBeLessThan(
        costs[i],
      );
    }
  });
  expect(summary(unlimited, 500).win).toBeGreaterThan(16.7);
  expect(
    offers[3].standard
      .filter((p) => p.count >= 5)
      .reduce((a, p) => a + p.weight, 0),
  ).toBe(75000);
});
it('conserves reserve and enforces each conversion bundle even after the NFT cap', () => {
  const g = fresh(),
    p = g.players[0];
  g.stats.redeemed = 4;
  for (const [i, [n, value]] of rates.entries()) {
    p.symbols = n;
    expect(liability(p)).toBe(value);
    g.reserve = value - 1;
    const old = structuredClone(g);
    expect(convert(g, 0, i)).toBeNull();
    expect(g).toEqual(old);
    g.reserve = value;
    expect(convert(g, 0, i)?.balance).toBe(old.players[0].balance + value);
    expect(g.reserve).toBe(0);
    expect(p.symbols).toBe(0);
  }
  expect(g.stats.payouts).toBe(130000);
  expect(g.stats.converted).toBe(19);
});
it('prioritizes fewer wins across brackets and retains blocked requests without debit', () => {
  const g = fresh();
  g.stats.redeemed = 3;
  for (const i of [0, 1, 2]) {
    g.players[i].symbols = 20;
    request(g, i, i === 2 ? 3 : 0);
  }
  g.players[0].redemptions = 1;
  expect(redeem(g, 0, 0)).toBeNull();
  settle(g);
  expect(g.players[1].redemptions).toBe(1);
  expect(g.stats.redeemed).toBe(4);
  expect(g.players[2].symbols).toBe(20);
  expect(g.players[0].request).toBe(0);
  advance(g);
  restock(g, 3);
  settle(g);
  expect(g.stats.redeemed).toBe(2);
  expect(g.players[2].symbols).toBe(0);
});
it('cancels an underfunded request and allows legacy earned symbols', () => {
  const g = fresh();
  spin(g, 0, 0, 6, 3);
  migrateV43(g);
  expect(g.players[0].extremeUsed).toBe(true);
  expect(g.players[0].symbols).toBe(10);
  g.players[0].symbols += 10;
  request(g, 0, 3);
  convert(g, 0, 3);
  expect(g.players[0].request).toBe(-1);
});
it('reconciles mixed simulated months including external demo income and conversions', () => {
  const g = fresh();
  let baseline = g.reserve + 40 * 120000;
  for (let i = 0; i < 12; i++) {
    creditIncome(g);
    baseline += g.stats.income;
    creditIncome(g);
    simulate(g, 'mixed');
    expect(g.stats.modes[0].packages[3]).toBeLessThanOrEqual(40);
    expect(g.stats.redeemed).toBeLessThanOrEqual(4);
    expect(g.players.every((p) => p.symbols >= 0 && p.used <= p.limit)).toBe(
      true,
    );
    expect(g.players.reduce((n, p) => n + p.balance, g.reserve)).toBe(baseline);
    advance(g);
  }
});
it('keeps V4.2 history and progress separate from risk counts', () => {
  const g = fresh();
  spin(g, 0, 0, 19, 2);
  const p = migrateV42(g).players[0];
  expect(p.history[0].legacyName).toBe('Max');
  expect(p.firstHit).toBe(false);
  expect(p.symbols).toBe(2);
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 0, 0]);
});
it('pays the cash kicker and starter pair once, including across months', () => {
  const g = fresh(),
    p = g.players[0];
  expect(spin(g, 0, 0, 19, 2)).toMatchObject({
    symbolCount: 2,
    balance: 116000,
    cost: 10000,
  });
  expect(p.symbols).toBe(2);
  expect(convert(g, 0, 0)).toBeTruthy();
  advance(g);
  expect(spin(g, 0, 0, 19, 1)).toMatchObject({
    symbolCount: 1,
    balance: 118000,
    cost: 5000,
  });
  expect(g.stats.modes[0].packages).toEqual([0, 1, 0, 0, 0]);
  expect(p.symbols).toBe(2);
});
it('protects the reserve and never upgrades bonus or unlimited spins', () => {
  const g = fresh(),
    p = g.players[0];
  g.reserve = 189999;
  expect(spin(g, 0, 0, 32, 2)).toBeNull();
  g.reserve = 190000;
  expect(spin(g, 0, 0, 32, 2)?.balance).toBe(310000);
  expect(g.reserve).toBe(0);
  g.reserve = 1000000;
  p.bonus[0] = 1;
  expect(spin(g, 0, 0, 32, 2)).toMatchObject({
    cost: 0,
    bundle: { value: 100000 },
  });
  expect(spin(g, 0, 1, 4, 2)).toMatchObject({
    cost: 500,
    bundle: { value: 8000 },
  });
  p.bonus[0] = 0;
  p.balance = 9999;
  expect(spin(g, 0, 0, 1, 2)).toBeNull();
});
it('upgrades existing demo balances without repeating the welcome award', () => {
  const g = fresh();
  spin(g, 0, 0, 27);
  g.players[1].symbols = 3;
  upgradeLedger(g);
  expect(g.players[0].firstHit).toBe(false);
  expect(g.players[1].firstHit).toBe(true);
});
