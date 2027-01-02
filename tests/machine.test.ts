import {
  collectorComplete,
  scoreFor,
  shareText,
} from '@/app/admin/machine/weekly';
import { weeklyGift } from '@/app/admin/machine/prizes';
import { expect, it, vi } from 'vitest';
import {
  fresh,
  replay,
  migrateV491,
  block,
  welcome,
  modify,
  migrateV48,
  closeDip,
  enterDip,
  slots,
  available,
  threshold,
  freeCollector,
  setCap,
  styleMachine,
  migrateV46,
  migrateV47,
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
// Isolate paid-turn cases from the weekly free turn.
function afterGift() {
  const g = fresh();
  // Test unmodified base payouts after First Two with the weekly draw closed.
  closeDip(g);
  for (const p of g.players)
    Object.assign(p, {
      weeklyFree: false,
      weeklyExtra: 0,
      holding: 1,
      earned: 5,
    });
  return g;
}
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
it('starts 40 isolated demo profiles with 115 paid spins and zero symbols', () => {
  const g = afterGift();
  expect(g.players).toHaveLength(40);
  expect(g.players.reduce((a, p) => a + p.limit, 0)).toBe(115);
  expect(g.players.every((p) => p.symbols === 0)).toBe(true);
  expect(g.reserve).toBe(startingReserve);
});
it('maps each exact bundle interval without rounding rare drops away', () => {
  for (const table of [
    unlimited,
    freeCollector,
    weeklyGift,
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
  expect((summary(freeCollector, 0).expectedTickets * 5) / 3).toBeLessThan(1);
});
it('keeps the boost on the first three paid turns, never on free spins', () => {
  const g = afterGift(),
    p = g.players[20];
  p.tierTickets[1] = 1;
  for (let i = 0; i < 2; i++) spin(g, 20, 0, 9);
  expect(p.tierSpins[1]).toBe(5);
  expect(odds(p, 0)).toBe(standard);
  for (let i = 0; i < 5; i++) spin(g, 20, 0, 19);
  expect(p.symbols).toBe(6);
  expect(p.used).toBe(2);
  expect(p.balance).toBe(124000);
  expect(odds(p, 0)).toBe(boosted);
  spin(g, 20, 0, 2);
  expect(odds(p, 0)).toBe(standard);
  advance(g);
  expect(p.used).toBe(0);
  expect(p.symbols).toBe(6);
  expect(odds(p, 0)).toBe(p.weeklyFree ? weeklyGift : freeCollector);
});
it('allows recursive free spins after exhaustion, separates modes and carries progress', () => {
  const g = afterGift(),
    p = g.players[20];

  for (let i = 0; i < 6; i++) spin(g, 20, 0, 9);
  expect(p.tierSpins[1]).toBe(2);
  expect(p.bonus).toEqual([5, 0]);
  for (let i = 0; i < 2; i++) spin(g, 20, 1, 5);
  expect(p.tickets).toEqual([0, 2]);
  advance(g);
  spin(g, 20, 1, 5);
  expect(p.tierSpins[1]).toBe(2);
  expect(p.bonus).toEqual([5, 5]);
  expect(p.symbols).toBe(0);
  expect(g.previous[0].modes[0].free).toBe(3);
});
it('rejects turns beyond limits and protects balance and reserve', () => {
  const g = afterGift();
  expect(spin(g, 0, 0, 0)?.cost).toBe(5000);
  expect(spin(g, 0, 0)).toBeNull();
  for (let i = 0; i < 1000; i++) expect(spin(g, 0, 1, 1)?.cost).toBe(500);
  g.players[0].balance = 499;
  expect(spin(g, 0, 1)).toBeNull();
  g.reserve = 0;
  expect(spin(g, 1, 0)).toBeNull();
});
it('enforces the shared cap, all four brackets, no stock no debit, and no automatic restock', () => {
  const g = afterGift();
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
it('reconciles the community ledger across weeks', () => {
  const g = afterGift();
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

it('keeps Classic weekly limits and uses the revised symbol table', () => {
  const g = afterGift();
  expect([...new Set(g.players.map((p) => p.limit))]).toEqual([
    1, 2, 3, 4, 5, 6,
  ]);
  expect(g.players.reduce((n, p) => n + fees[0] * p.limit, 0)).toBe(575000);
  for (const table of [boosted, standard]) {
    for (const [level, weights] of [
      [320, 230, 50, 220, 150, 30],
      [180, 360, 25, 110, 15, 240, 35, 25, 10],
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
  const g = afterGift();
  g.players[12].symbols = 3;
  expect(spin(g, 12, 0, 27)).toMatchObject({
    level: 3,
    symbolCount: 3,
    cost: 5000,
  });
  expect(g.players[12].symbols).toBe(6);
  expect(g.stats.modes[0].squigs).toBe(3);
  redeem(g, 12, 0);
  expect(g.players[12].symbols).toBe(1);
  expect(spin(g, 12, 0, 19)).toMatchObject({ level: 2, symbolCount: 1 });
  expect(g.stats.modes[0].squigs).toBe(4);
});
it('guards the doubled jackpot and leaves unlimited mode independent', () => {
  const g = afterGift();
  g.reserve = 144999;
  expect(spin(g, 0, 0, 32)).toBeNull();
  expect(spin(g, 0, 1, 1)?.cost).toBe(500);
  g.reserve = 145000;
  expect(spin(g, 0, 0, 32)?.bundle?.value).toBe(150000);
  expect(g.reserve).toBe(0);
});
it('keeps earned progress and rounds odd V4 usage up on upgrade', () => {
  const g = afterGift();
  for (const p of g.players) p.limit *= 2;
  Object.assign(g.players[0], { used: 3, symbols: 9, bonus: [2, 1] });
  expect(migrateV4(g).players[0]).toMatchObject({
    limit: 1,
    used: 2,
    symbols: 9,
    bonus: [2, 1],
  });
});
it('commits one jackpot with multiple FREE crossings and ten exchangeable symbols', () => {
  const g = afterGift(),
    p = g.players[0];
  p.tierTickets[1] = 2;
  const rng = vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    const result = spin(g, 0, 0, 32);
    expect(result?.bundle).toMatchObject({
      spins: 10,
      tickets: 5,
      value: 150000,
      count: 10,

      jackpot: true,
      startTickets: 2,
    });
    expect(p).toMatchObject({
      balance: 265000,
      symbols: 10,
      tierSpins: [0, 10, 0, 0, 0],
      tierTickets: [0, 1, 0, 0, 0],
      bonus: [0, 0],
      tickets: [0, 0],
      used: 1,
    });
    expect(g.stats.modes[0]).toMatchObject({
      tickets: 5,
      squigs: 10,
      paid: 1,
      outflow: 150000,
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
        const g = afterGift(),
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
        expect(player.tierTickets[t]).toBe(p.tickets % 3);
        expect(player.tierSpins[t === 3 ? 2 : t]).toBe(
          Math.floor(p.tickets / 3) * 5,
        );
        expect(player.balance).toBe(120000 - costs[t] + p.value);
        expect(g.reserve + player.balance).toBe(startingReserve + 120000);
      }
    }
});
it('limits Extreme to once a week, pays exact counts, and combines a ticket and symbol', () => {
  const g = afterGift(),
    p = g.players[39];
  for (const [i, n] of [1, 1, 1, 2, 3, 5, 10].entries()) {
    advance(g);
    p.weeklyFree = false;
    p.weeklyExtra = 0;
    p.bonus[0] = 0;
    p.balance = 120000;
    expect(spin(g, 39, 0, i, 3)).toMatchObject({ cost: 30000, symbolCount: n });
    while (p.bonus[0]) expect(spin(g, 39, 0, 0, 3)?.cost).toBe(0);
    expect(spin(g, 39, 0, i, 3)).toBeNull();
    expect(p.symbols).toBe([1, 2, 3, 5, 8, 13, 23][i]);
  }
  expect(p.tierTickets[3]).toBe(2);
  expect(p.tierSpins[2]).toBe(15);
  p.bonus[0] = 1;
  expect(spin(g, 39, 0, 0, 3)).toMatchObject({ cost: 0, level: 0 });
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 1, 0]);
});
it('lets boosted, first-hit and free symbols fund a single exchange', () => {
  const g = afterGift(),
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
  const g = afterGift();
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
it('targets 30–40% cash profits, more multi-prizes and finite free chains', () => {
  for (const [i, o] of offers.entries()) {
    for (const t of [o.standard, o.boosted]) {
      const s = summary(t, costs[i]);
      expect(s.win).toBeGreaterThanOrEqual(30);
      expect(s.win).toBeLessThanOrEqual(40);
      if (i === 3) {
        expect(s.max).toBe(750000);
        expect(t.filter((p) => p.jackpot)).toMatchObject([
          { value: 750000, weight: 5000, count: 10, tickets: 5 },
        ]);
        expect(s.symbol).toBe(100);
      } else {
        expect(s.multi).toBeGreaterThanOrEqual(35);
        expect(s.multi).toBeLessThanOrEqual(50);
      }
    }
  }
  for (const t of [freeCollector, unlimited])
    expect((summary(t, 0).expectedTickets * 5) / 3).toBeLessThan(1);
  expect(summary(unlimited, 500).win).toBeGreaterThanOrEqual(30);
});
it('conserves reserve and enforces each conversion bundle even after the NFT cap', () => {
  const g = afterGift(),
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
  const g = afterGift();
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
  const g = afterGift();
  spin(g, 0, 0, 6, 3);
  migrateV43(g);
  expect(g.players[0].extremeUsed).toBe(true);
  expect(g.players[0].symbols).toBe(10);
  g.players[0].symbols += 10;
  request(g, 0, 3);
  convert(g, 0, 3);
  expect(g.players[0].request).toBe(-1);
});
it('reconciles mixed simulated weeks including external demo income and conversions', () => {
  const g = afterGift();
  let baseline = g.reserve + 40 * 120000;
  for (let i = 0; i < 52; i++) {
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
  const g = afterGift();
  spin(g, 0, 0, 19, 2);
  const p = migrateV42(g).players[0];
  expect(p.history[0].legacyName).toBe('Max');
  expect(p.firstHit).toBe(false);
  expect(p.symbols).toBe(2);
  expect(g.stats.modes[0].packages).toEqual([0, 0, 0, 0, 0]);
});
it('pays the cash kicker and starter pair once, including across weeks', () => {
  const g = afterGift(),
    p = g.players[0];
  expect(spin(g, 0, 0, 19, 2)).toMatchObject({
    symbolCount: 2,
    balance: 116000,
    cost: 10000,
  });
  expect(p.symbols).toBe(2);
  expect(convert(g, 0, 0)).toBeTruthy();
  advance(g);
  spin(g, 0, 0, 0);
  p.weeklyExtra = 0;
  expect(spin(g, 0, 0, 19, 1)).toMatchObject({
    symbolCount: 1,
    balance: 118100,
    cost: 5000,
  });
  expect(g.stats.modes[0].packages).toEqual([0, 1, 0, 0, 0]);
  expect(p.symbols).toBe(2);
});
it('protects the reserve and never upgrades bonus or unlimited spins', () => {
  const g = afterGift(),
    p = g.players[0];
  g.reserve = 339999;
  expect(spin(g, 0, 0, 32, 2)).toBeNull();
  g.reserve = 340000;
  expect(spin(g, 0, 0, 32, 2)?.balance).toBe(460000);
  expect(g.reserve).toBe(0);
  g.reserve = 1000000;
  p.bonus[0] = 1;
  expect(spin(g, 0, 0, 32, 0)).toMatchObject({
    cost: 0,
    bundle: { value: 15000 },
  });
  expect(spin(g, 0, 1, 4, 2)).toMatchObject({
    cost: 500,
    bundle: { value: 25000 },
  });
  p.bonus[0] = 0;
  p.tierSpins[2] = 0;
  p.balance = 9999;
  expect(spin(g, 0, 0, 1, 2)).toBeNull();
});
it('upgrades existing demo balances without repeating the welcome award', () => {
  const g = afterGift();
  spin(g, 0, 0, 27);
  g.players[1].symbols = 3;
  upgradeLedger(g);
  expect(g.players[0].firstHit).toBe(false);
  expect(g.players[1].firstHit).toBe(true);
});

it('uses one gift and two weekly turns before banked turns, independent of unlimited', () => {
  const g = fresh(),
    p = g.players[0];
  p.bonus[0] = 1;
  spin(g, 0, 1, 0);
  expect(p.weeklyFree).toBe(true);
  p.balance = 0;
  expect(spin(g, 0, 0, 0, 3)).toMatchObject({ cost: 0, balance: 100 });
  for (let i = 0; i < 2; i++) expect(spin(g, 0, 0, 0, 3)?.cost).toBe(0);
  expect(p).toMatchObject({
    bonus: [1, 0],
    extremeUsed: false,
    used: 0,
    weeklyFree: false,
    weeklyExtra: 0,
  });
  expect(spin(g, 0, 0, 0)?.cost).toBe(0);
  expect(spin(g, 0, 0, 0)).toBeNull();
  expect(g.stats.weekly).toBe(3);
  advance(g);
  advance(g);
  expect(p.weeklyExtra).toBe(2);
});
it('awards First Two once, pauses skipped weeks, never resets on spending and respects drops', () => {
  const g = fresh(),
    p = g.players[0];
  const dry = () => {
    spin(g, 0, 0, 0);
    advance(g);
  };
  spin(g, 1, 1, 0);
  spin(g, 2, 0, 12);
  dry();
  expect(g.players[1].symbols).toBe(0);
  expect(g.players[2].symbols).toBe(2);
  expect(p.symbols).toBe(1);
  expect(convert(g, 0, 0)).toBeTruthy();
  dry();
  expect(p).toMatchObject({ earned: 2, symbols: 1 });
  dry();
  advance(g);
  expect(p.dry).toBe(1);
  dry();
  expect(p.earned).toBe(3);
  dry();
  dry();
  dry();
  dry();
  expect(threshold(p)).toBe(3);
  dry();
  dry();
  expect(p.earned).toBe(5);
  dry();
  expect(p.earned).toBe(6);
});
it('enforces the adjustable shared cap for manual, queued and batch redemptions', () => {
  const g = fresh();
  expect(g.cap).toBe(4);
  for (const n of [-1, 13, 1.5, NaN]) expect(setCap(g, n)).toBe(false);
  setCap(g, 0);
  for (let i = 0; i < 8; i++) {
    g.players[i].symbols = 10;
    request(g, i, 0);
    restock(g, 0);
  }
  settle(g);
  expect(redeem(g, 0, 0)).toBeNull();
  expect(g.stats.redeemed).toBe(0);
  setCap(g, 2);
  closeDip(g);
  settle(g);
  expect(g.stats.redeemed).toBe(2);
  expect(setCap(g, 1)).toBe(false);
  setCap(g, 6);
  settle(g);
  expect(g.stats.redeemed).toBe(6);
  advance(g);
  expect(g.cap).toBe(6);
  setCap(g, 1);
  simulate(g, 'mixed');
  expect(g.stats.redeemed).toBeLessThanOrEqual(1);
});
it('persists earned prizes across upgrades and charges only once per cabinet finish', () => {
  const g = afterGift();
  spin(g, 0, 0, 27);
  g.reserve -= startingReserve - 1000000;
  const p = migrateV46(g).players[0];
  expect(p).toMatchObject({
    symbols: 3,
    weeklyFree: true,
    legend: true,
    hit: true,
  });
  styleMachine(g, 0, 1);
  styleMachine(g, 0, -1);
  styleMachine(g, 0, 1);
  expect(p).toMatchObject({ symbols: 2, styles: [1], style: 1 });
  expect(g.stats.cosmetics).toBe(1);
  expect(g.stats.redeemed).toBe(0);
});

it('restores every tier weekly, credits seven days once and preserves banked rewards', () => {
  const g = fresh();
  for (let w = 1; w <= 2; w++) {
    expect(g.week).toBe(w);
    const before = g.players.map((p) => p.balance);
    creditIncome(g);
    creditIncome(g);
    for (const [tier, id] of [0, 12, 20, 27, 30, 36].entries()) {
      const p = g.players[id];
      expect(p.balance - before[id]).toBe(
        [266, 1135, 2305, 4711, 7657, 26115][tier],
      );
      for (let n = 0; n < tier + 3; n++)
        expect(spin(g, id, 0, 0)?.cost).toBe(0);
      for (let n = 0; n <= tier; n++)
        expect(spin(g, id, 0, 0, 4)?.cost).toBe(500);
      expect(spin(g, id, 0, 0, 4)).toBeNull();
    }
    g.players[39].bonus[0] = 5;
    advance(g);
    expect(g.players[39].bonus[0]).toBe(5);
  }
});
it('starts V4.8 week one without duplicating V4.7 loot or turning months into weeks', () => {
  const g = fresh();
  for (const p of g.players) p.limit *= 3;
  const p = g.players[0];
  Object.assign(p, {
    symbols: 6,
    used: 3,
    extremeUsed: true,
    dry: 2,
    request: 0,
    bonus: [2, 1],
    tickets: [1, 2],
  });
  g.stats.redeemed = 3;
  g.cap = 6;
  migrateV47(g);
  expect(g.week).toBe(1);
  expect(g.cap).toBe(6);
  expect(g.stats.redeemed).toBe(0);
  expect(p).toMatchObject({
    limit: 1,
    symbols: 6,
    used: 0,
    extremeUsed: false,
    dry: 0,
    request: 0,
    weeklyFree: true,
    bonus: [2, 1],
    tickets: [1, 2],
  });
  expect(g.players[39].limit).toBe(6);
});

it('welcomes first-time and founding profiles once and preserves funds through migration', () => {
  const g = fresh();
  g.players[2].symbols = 1;
  g.players[2].redemptions = 1;
  migrateV48(g);
  expect(g.players[2].earned).toBeGreaterThanOrEqual(6);
  for (const id of [0, 39]) {
    const p = g.players[id];
    p.founder = !!id;
    p.bonus[0] = 3;
    expect(welcome(g, id)).toBe(true);
    advance(g);
    expect(welcome(g, id)).toBe(false);
    expect(p.balance).toBe(120500);
    expect(p.bonus[0]).toBe(8);
  }
  expect(g.reserve).toBe(startingReserve - 1000);
});
it('boosts paid cash by holdings only, never a jackpot, free spin or unlimited', () => {
  const g = fresh(),
    p = g.players[39];
  expect(spin(g, 39, 0, 0)?.bundle?.value).toBe(100);
  p.weeklyExtra = 0;
  expect(spin(g, 39, 0, 0)?.bundle?.value).toBe(625);
  expect(spin(g, 39, 1, 0)?.bundle?.value).toBe(50);
  expect(spin(g, 39, 0, 6, 3)?.bundle?.value).toBe(750000);
  expect(g.stats.boosts).toBe(125);
  const q = g.players[12];
  q.weeklyFree = false;
  q.weeklyExtra = 0;
  expect(spin(g, 12, 0, 0)?.bundle?.value).toBe(525);
});
it('charges only the fewest-win eligible buyer and consumes one listing and slot once', () => {
  const g = fresh();
  g.players[0].dipWins = 2;
  expect(enterDip(g, 0)).toBe(true);
  expect(enterDip(g, 0)).toBe(false);
  enterDip(g, 1);
  enterDip(g, 2);
  g.players[2].balance = 29999;
  expect(g.players[1].balance).toBe(120000);
  closeDip(g);
  closeDip(g);
  expect(enterDip(g, 3)).toBe(false);
  expect(g.players[0].balance).toBe(120000);
  expect(g.players[1]).toMatchObject({ balance: 90000, dipWins: 1 });
  expect(g.players[2].balance).toBe(29999);
  expect(g.reserve).toBe(startingReserve + 30000);
  expect(inventory(g, 0)).toHaveLength(3);
  expect(g.stats.redeemed).toBe(1);
  advance(g);
  expect(enterDip(g, 1)).toBe(true);
});
it.each(['empty', 'unfunded', 'sold'])(
  'holds last slot and under-100K stock until close, then settles %s',
  (scenario) => {
    const g = fresh();
    for (let i = 0; i < 5; i++) {
      g.players[i].symbols = 5;
      request(g, i, 0);
    }
    settle(g);
    expect(slots(g)).toBe(0);
    expect(g.stats.redeemed).toBe(3);
    expect(available(g, 0)).toBe(0);
    expect(inventory(g, 0)).toHaveLength(1);
    if (scenario !== 'empty') enterDip(g, 7);
    if (scenario === 'unfunded') g.players[7].balance = 0;
    advance(g);
    expect(g.previous[0]).toMatchObject({
      redeemed: 4,
      dipRevenue: scenario === 'sold' ? 30000 : 0,
      spent: scenario === 'sold' ? 15 : 20,
    });
    expect(g.stats.redeemed).toBe(0);
    expect(inventory(g, 0)).toHaveLength(0);
  },
);
it('handles missing inventory and cap reductions without billing or losing the vault queue', () => {
  const g = fresh();
  enterDip(g, 0);
  setCap(g, 1);
  g.stock = inventory(g, 1);
  g.players[2].symbols = 10;
  request(g, 2, 1);
  closeDip(g);
  expect(g.players[2].redemptions).toBe(1);
  advance(g);
  restock(g, 0);
  enterDip(g, 0);
  setCap(g, 0);
  closeDip(g);
  expect(g.stats.redeemed).toBe(0);
  expect(g.players[0].balance).toBe(120000);
  expect(g.reserve).toBe(startingReserve);
});
it('buys cosmetic mods once, switches by slot and keeps founder access separate', () => {
  const g = fresh(),
    p = g.players[0];
  modify(g, 0, 7);
  modify(g, 0, 6);
  expect(p.owned).toEqual([]);
  modify(g, 1, 7);
  expect(g.players[1].equipped).toEqual([7]);
  modify(g, 0, 0);
  modify(g, 0, 1);
  modify(g, 0, 3);
  modify(g, 0, 0);
  expect(p.equipped).toEqual([1, 0]);
  expect(p.balance).toBe(45000);
  expect(g.stats.shopRevenue).toBe(75000);
  expect(g.reserve).toBe(startingReserve + 75000);
  advance(g);
  modify(g, 0, 0);
  modify(g, 0, 0);
  expect(p.balance).toBe(45000);
});

it('counts every welcome and weekly replay and stops before charging Classic', () => {
  const g = fresh();
  welcome(g, 39);
  for (let left = 13; left > 0; left--) {
    expect(replay(g, 39, 0)).toMatchObject({
      total: left,
      weekly: Math.max(0, left - 5),
      banked: Math.min(5, left),
      label: 'Play free spin · ' + left + ' left',
    });
    expect(spin(g, 39, 0, 0)?.cost).toBe(0);
  }
  expect(replay(g, 39, 0)).toMatchObject({
    total: 0,
    label: '',
    reason: 'Free spins complete',
  });
  expect(g.players[39].used).toBe(0);
  expect(spin(g, 39, 0, 0)?.cost).toBe(5000);
  expect(replay(g, 39, 0).label).toContain('5,000');
});
it('counts new five-turn awards once on the last free replay in either mode', () => {
  for (const mode of [0, 1] as const) {
    const g = fresh(),
      p = g.players[0];
    p.weeklyFree = false;
    p.weeklyExtra = 0;
    p.bonus[mode] = 1;
    p.tickets[mode] = 2;
    spin(g, 0, mode, mode ? 5 : 2);
    expect(replay(g, 0, mode).total).toBe(5);
    for (let i = 0; i < 5; i++) spin(g, 0, mode, 0);
    expect(replay(g, 0, mode).label).toBe('');
  }
});

it('keeps partial paid sets, replay prizes and unspent turns isolated across switches', () => {
  const g = afterGift(),
    p = g.players[39];
  spin(g, 39, 0, 5, 0);
  spin(g, 39, 0, 2, 2);
  expect(p.tierTickets).toEqual([2, 0, 1, 0, 0]);
  expect(p.tierSpins.every((n) => !n)).toBe(true);
  spin(g, 39, 0, 2, 0);
  spin(g, 39, 0, 5, 2);
  expect(p.tierSpins).toEqual([5, 0, 5, 0, 0]);
  expect(replay(g, 39, 0)).toMatchObject({ risk: 2, total: 5 });
  for (const i of [0, 2, 0] as const) {
    expect(odds(p, 0, i)).toBe(offers[i].standard);
    expect(spin(g, 39, 0, 0, i)).toMatchObject({
      cost: 0,
      upgrade: i,
      bundle: { value: offers[i].standard[0].value },
    });
  }
  expect(p.tierSpins).toEqual([3, 0, 4, 0, 0]);
  expect(p.used).toBe(4);
  expect(spin(g, 39, 0, 0, 1)?.cost).toBe(5000);
  advance(g);
  expect(p.tierSpins).toEqual([3, 0, 4, 0, 0]);
  expect(g.players[38].tierSpins.every((n) => !n)).toBe(true);
});
it('turns a full Extreme set into five High spins even after the paid limit, with reserve checks', () => {
  const g = afterGift(),
    p = g.players[0];
  p.tierTickets[2] = 2;
  expect(spin(g, 0, 0, 5, 3)?.bundle).toMatchObject({
    rewardTier: 2,
    spins: 5,
  });
  expect(p.tierTickets[2]).toBe(2);
  expect(replay(g, 0, 0)).toMatchObject({
    risk: 2,
    label: 'High free spin · 5 left',
  });
  g.reserve = 349999;
  expect(block(g, 0, 0, 2)).toBe('Reserve too low');
  expect(spin(g, 0, 0, 0, 2)).toBeNull();
  g.reserve = 5000000;
  for (let left = 5; left; left--) {
    expect(replay(g, 0, 0).total).toBe(left);
    expect(spin(g, 0, 0, 0, 2)).toMatchObject({
      cost: 0,
      bundle: { value: 1500 },
    });
  }
  expect(replay(g, 0, 0).label).toBe('');
  expect(p).toMatchObject({ used: 1, extremeUsed: true });
  expect(g.stats.tierPlayed[2]).toBe(5);
});
it('preserves legacy untiered progress and keeps free-on-free stars regular', () => {
  const g = afterGift(),
    p = g.players[39];
  p.bonus = [4, 2];
  p.tickets = [2, 1];
  migrateV491(g);
  expect(p.bonus).toEqual([4, 2]);
  expect(p.tickets).toEqual([2, 1]);
  p.tierSpins[4] = 1;
  expect(spin(g, 39, 0, 2, 4)?.bundle?.spins).toBe(5);
  expect(p.bonus).toEqual([9, 2]);
  expect(p.tierSpins[4]).toBe(0);
  expect(p.tickets).toEqual([0, 1]);
});
it('names the next saved tier after the active bank runs out and never bills on replay', () => {
  const g = afterGift(),
    p = g.players[39];
  p.tierSpins[2] = 1;
  p.tierSpins[0] = 2;
  spin(g, 39, 0, 0, 2);
  const next = replay(g, 39, 0);
  expect(next).toMatchObject({ risk: 0, label: 'Low free spin · 2 left' });
  expect(spin(g, 39, 0, 0, next.risk)?.cost).toBe(0);
  expect(p.tierSpins).toEqual([1, 0, 0, 0, 0]);
});

it.each([4, 0, 1, 2] as const)(
  'repeats paid tier %i at the displayed price, even with another bank',
  (t) => {
    const g = afterGift(),
      p = g.players[39];
    const other = t === 0 ? 1 : 0;
    p.tierSpins[other] = 3;
    spin(g, 39, 0, 0, t);
    const next = replay(g, 39, 0);
    expect(next).toMatchObject({ risk: t, fee: costs[t], total: 0 });
    expect(next.label).toContain(costs[t].toLocaleString('en-US') + ' $CHARM');
    expect(spin(g, 39, 0, 0, next.risk)).toMatchObject({
      cost: costs[t],
      upgrade: t,
    });
    expect(p.tierSpins[other]).toBe(3);
  },
);
it('quotes a switch without spending and blocks unavailable repeats', () => {
  const g = afterGift(),
    p = g.players[39];
  spin(g, 39, 0, 0, 3);
  expect(replay(g, 39, 0)).toMatchObject({
    risk: 3,
    label: '',
    reason: 'Extreme used this week',
  });
  const before = structuredClone(g);
  const low = replay(g, 39, 0, 0);
  expect(low.label).toBe('Spin again · Low · 2,600 $CHARM');
  expect(g).toEqual(before);
  expect(spin(g, 39, 0, 0, low.risk)?.cost).toBe(2600);
  expect(replay(g, 39, 0).risk).toBe(0);
  p.balance = 500;
  expect(replay(g, 39, 0).label).toBe('');
  expect(replay(g, 39, 0, 4).fee).toBe(500);
  p.used = p.limit;
  expect(replay(g, 39, 0, 4).label).toBe('');
  expect(replay(g, 39, 1).label).toBe('Spin again · 500 $CHARM');
});

it('waits for weekly gifts, regular free spins, all risk banks and paid Collector turns', () => {
  const g = afterGift(),
    p = g.players[0];
  expect(collectorComplete(p)).toBe(false);
  spin(g, 0, 0, 5, 3);
  expect(p.used).toBe(p.limit);
  expect(collectorComplete(p)).toBe(false);
  for (let i = 0; i < 5; i++) spin(g, 0, 0, 0, 2);
  expect(collectorComplete(p)).toBe(true);
  p.bonus[0] = 1;
  p.tickets[0] = 2;
  spin(g, 0, 0, 2);
  expect(p.bonus[0]).toBe(5);
  expect(collectorComplete(p)).toBe(false);
  for (let i = 0; i < 5; i++) spin(g, 0, 0, 0);
  p.weeklyFree = true;
  p.weeklyExtra = 1;
  spin(g, 0, 0, 0);
  expect(collectorComplete(p)).toBe(false);
  spin(g, 0, 0, 0);
  p.bonus[1] = 5;
  expect(collectorComplete(p)).toBe(true);
  expect(scoreFor(p, g.week)).toMatchObject({
    paid: 1,
    free: 13,
    unlocked: 10,
    spent: 30000,
  });
});
it('isolates combined spin winnings from wallets, exchanges, other players and weeks', () => {
  const g = afterGift(),
    p = g.players[0];
  const last = spin(g, 0, 0, 32, 1)!;
  const s = scoreFor(p, g.week);
  expect(s).toMatchObject({
    won: last.bundle!.value,
    spent: 5000,
    stars: 5,
    symbols: 10,
    unlocked: 5,
    paid: 1,
    free: 0,
  });
  const snapshot = structuredClone(s);
  expect(convert(g, 0, 0)).toBeTruthy();
  expect(scoreFor(p, g.week)).toEqual(snapshot);
  spin(g, 0, 1, 1);
  expect(scoreFor(p, g.week)).toMatchObject({
    won: 150500,
    spent: 5500,
    paid: 2,
  });
  expect(scoreFor(g.players[1], g.week).won).toBe(0);
  expect(shareText(s)).toContain('Simulated');
  expect(shareText(scoreFor(p, g.week))).toContain(
    '150,500 $CHARM won (145,000 net)',
  );
  advance(g);
  expect(collectorComplete(p)).toBe(false);
  expect(scoreFor(p, g.week)).toMatchObject({
    won: 0,
    free: 0,
    spent: 0,
    paid: 0,
    symbols: 0,
  });
});
it('restores legacy receipts once and keeps the full score beyond the history limit', () => {
  const g = afterGift(),
    p = g.players[0];
  spin(g, 0, 0, 0);
  const old = {
    ...p.score!,
    paid: 106,
    spent: p.score!.spent + 105 * 500,
    won: p.score!.won + 105 * 50,
  };
  p.score = undefined;
  for (let i = 0; i < 105; i++) spin(g, 0, 1, 0);
  expect(p.history).toHaveLength(100);
  expect(scoreFor(p, g.week)).toEqual(old);
  expect(scoreFor(JSON.parse(JSON.stringify(p)), g.week)).toEqual(old);
  p.score = undefined;
  expect(scoreFor(p, g.week).partial).toBe(true);
});
it('counts paid and free $CHARM ONLY results without gating Collector sharing', () => {
  const g = afterGift(),
    p = g.players[0];
  p.tickets[1] = 2;
  spin(g, 0, 1, 7);
  expect(collectorComplete(p)).toBe(false);
  spin(g, 0, 0, 0);
  expect(collectorComplete(p)).toBe(true);
  const before = structuredClone(scoreFor(p, g.week));
  expect(before).toMatchObject({ paid: 2, unlocked: 5 });
  spin(g, 0, 1, 0);
  expect(collectorComplete(p)).toBe(true);
  expect(scoreFor(p, g.week)).toMatchObject({
    won: before.won + 50,
    spent: before.spent,
    free: 1,
  });
  expect(shareText(before)).toContain('All modes');
});
it('backfills saved Collector scores once and preserves the share flag', () => {
  const g = afterGift(),
    p = g.players[0];
  spin(g, 0, 0, 0);
  const legacy = { ...p.score!, shared: true, includesCharmOnly: undefined };
  spin(g, 0, 1, 1);
  p.score = legacy;
  const expected = {
    ...legacy,
    includesCharmOnly: true,
    paid: 2,
    won: legacy.won + 500,
    spent: legacy.spent + 500,
  };
  expect(scoreFor(p, g.week)).toEqual(expected);
  spin(g, 0, 1, 0);
  expect(scoreFor(p, g.week)).toEqual({
    ...expected,
    paid: 3,
    won: expected.won + 50,
    spent: expected.spent + 500,
  });
});
