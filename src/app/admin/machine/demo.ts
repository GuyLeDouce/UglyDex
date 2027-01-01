// V4.1 sandbox. Fixtures use the Jan 1 public tier distribution and listing prices.
// Nothing here is a wallet, a reservation, or a claim against live inventory.
export const tiers = ['1–5', '6–15', '16–30', '31–50', '51–100', '101+'];
export const levels = ['Common', 'Uncommon', 'Rare', 'Legendary'];
export const brackets = [5, 10, 15, 20];
export const ranges = [
  '30K – <100K',
  '100K – <200K',
  '200K – <300K',
  '300K – <500K',
];
export const pool = [1264, 1994, 1700, 2195, 2109, 2403, 88, 1796, 1458];
const prices = [
  60300, 62300, 75800, 97100, 114900, 137600, 159600, 177700, 212800,
];
export const money = (n: number) => n.toLocaleString('en-US') + ' $CHARM';
export const fees = [5000, 500];
export const boostLength = 3;
export type Mode = 0 | 1;
export const names = ['Collector', '$CHARM only'];
export const cap = 4;
export const startingReserve = 1000000;
const cash = (value: number, weight: number, level: number) => ({
  value,
  weight,
  level,
  kind: 'cash' as const,
});
const ticket = { value: 0, weight: 60, level: 1, kind: 'free' as const };
// Keep the previous expected monthly symbols and cash with half the paid turns.
// Boost: 7% + 3 × 1% = 0.10 symbols. Standard: 1.4% + 3 × 0.2% = 0.02.
const collector = (boost: boolean) => [
  cash(1000, boost ? 89 : 177, 0),
  cash(2000, boost ? 330 : 306, 0),
  cash(5000, 325, 1),
  cash(10000, 90, 1),
  cash(20000, 20, 2),
  cash(50000, 5, 2),
  cash(100000, 1, 3),
  ticket,
  {
    value: 0,
    weight: boost ? 70 : 14,
    level: 2,
    kind: 'squig' as const,
    count: 1,
  },
  {
    value: 0,
    weight: boost ? 10 : 2,
    level: 3,
    kind: 'squig' as const,
    count: 3,
  },
];
export const boosted = collector(true),
  standard = collector(false);
export const unlimited = [
  cash(100, 450, 0),
  cash(500, 310, 0),
  cash(750, 130, 1),
  cash(2000, 45, 2),
  cash(8000, 5, 3),
  ticket,
];
type Prize = (typeof standard)[number];
export const label = (p: Prize) =>
  p.kind === 'cash'
    ? money(p.value)
    : p.kind === 'free'
      ? 'FREE symbol'
      : p.count === 1
        ? '1 SQUIG symbol'
        : p.count + ' SQUIG symbols';
export function draw(table: Prize[], random = Math.random()) {
  let roll = Math.floor(random * 1000);
  return table.findIndex((p) => (roll -= p.weight) < 0);
}
const stats = () => ({
  paid: 0,
  free: 0,
  inflow: 0,
  outflow: 0,
  tickets: 0,
  squigs: 0,
  forced: 0,
});
const month = () => ({
  modes: [stats(), stats()],
  active: [] as number[],
  redeemed: 0,
  spent: 0,
  listingValue: 0,
});
export type Result = {
  title: string;
  detail: string;
  level: number;
  token?: number;
  symbolCount?: number;
  kind: Prize['kind'] | 'redeem';
  mode: Mode;
  cost: number;
  month: number;
  balance: number;
  forced: boolean;
};
export function fresh() {
  const players = [12, 8, 7, 3, 6, 4].flatMap((n, i) =>
    Array.from({ length: n }, () => ({
      limit: boostLength * (i + 1),
      used: 0,
      balance: 120000,
      symbols: 3,
      tickets: [0, 0],
      bonus: [0, 0],
      history: [] as Result[],
    })),
  );
  return {
    players,
    reserve: startingReserve,
    month: 1,
    stats: month(),
    previous: [] as ReturnType<typeof month>[],
    stock: pool.map((token, i) => ({
      token,
      price: prices[i],
      id: '#' + token,
    })),
    serial: 0,
  };
}
export type Game = ReturnType<typeof fresh>;
export type Player = Game['players'][number];
export function odds(p: Player, mode: Mode) {
  return mode
    ? unlimited
    : p.bonus[0] || p.used >= boostLength
      ? standard
      : boosted;
}
export function block(g: Game, id: number, mode: Mode) {
  const p = g.players[id],
    cost = p.bonus[mode] ? 0 : fees[mode];
  if (!mode && cost && p.used >= p.limit) return 'Monthly plays used';
  if (p.balance < cost) return 'Low demo balance';
  if (g.reserve + cost < Math.max(...odds(p, mode).map((prize) => prize.value)))
    return 'Reserve too low';
  return '';
}
function record(
  g: Game,
  id: number,
  result: Omit<Result, 'balance' | 'month'>,
) {
  const p = g.players[id];
  if (!g.stats.active.includes(id)) g.stats.active.push(id);
  const row = { ...result, month: g.month, balance: p.balance };
  p.history.unshift(row);
  p.history.length = Math.min(100, p.history.length);
  return row;
}
// Mutate only a private draft of the simulated ledger.
export function spin(g: Game, id: number, mode: Mode, forced = -1) {
  if (block(g, id, mode)) return null;
  const p = g.players[id],
    table = odds(p, mode),
    s = g.stats.modes[mode];
  const prize = table[forced < 0 ? draw(table) : forced];
  if (!prize) return null;
  const cost = p.bonus[mode] ? 0 : fees[mode];
  if (cost) {
    s.paid++;
    if (!mode) p.used++;
  } else {
    p.bonus[mode]--;
    s.free++;
  }
  if (forced >= 0) s.forced++;
  s.inflow += cost;
  s.outflow += prize.value;
  p.balance += prize.value - cost;
  g.reserve += cost - prize.value;
  let detail =
    'Net ' + (prize.value > cost ? '+' : '') + money(prize.value - cost);
  if (prize.kind === 'free') {
    s.tickets++;
    p.tickets[mode]++;
    if (p.tickets[mode] === 3) {
      p.tickets[mode] = 0;
      p.bonus[mode] += 5;
      detail = '+5 free spins · ' + names[mode];
    } else detail = p.tickets[mode] + ' / 3 collected · ' + names[mode];
  } else if (prize.kind === 'squig') {
    p.symbols += prize.count;
    s.squigs += prize.count;
    detail = p.symbols + ' SQUIG symbols collected';
  }
  return record(g, id, {
    title: label(prize),
    symbolCount: prize.kind === 'squig' ? prize.count : undefined,
    detail,
    level: prize.level,
    cost,
    kind: prize.kind,
    mode,
    forced: forced >= 0,
  });
}
export function inventory(g: Game, b: number) {
  const thresholds = [30000, 100000, 200000, 300000, 500000];
  return g.stock.filter(
    (t) => t.price >= thresholds[b] && t.price < thresholds[b + 1],
  );
}
export function redeem(g: Game, id: number, b: number) {
  const p = g.players[id],
    cost = brackets[b],
    items = inventory(g, b);
  if (!items.length || g.stats.redeemed >= cap || p.symbols < cost) return null;
  const item = items[Math.floor(Math.random() * items.length)];
  p.symbols -= cost;
  g.stats.redeemed++;
  g.stats.spent += cost;
  g.stats.listingValue += item.price;
  g.stock.splice(g.stock.indexOf(item), 1);
  return record(g, id, {
    title: 'Squig ' + item.id,
    token: item.token,
    level: 3,
    kind: 'redeem',
    mode: 0,
    cost: 0,
    detail: cost + ' symbols · Simulated only',
    forced: false,
  });
}
export function restock(g: Game, b: number) {
  // Explicitly synthetic IDs and reused fixture art. Never recreate a real listing.
  g.stock.push({
    token: pool[b * 2],
    price: [75000, 150000, 250000, 400000][b],
    id: 'DEMO-' + ++g.serial,
  });
}
export function advance(g: Game) {
  g.previous = [g.stats, ...g.previous.slice(0, 11)];
  g.month++;
  g.stats = month();
  for (const p of g.players) p.used = 0;
}
export function simulate(g: Game) {
  const order = g.players.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (const id of order) {
    // Stop even when a custom random source produces an endless free-spin chain.
    for (let n = 0; n < 500 && !block(g, id, 0); n++) spin(g, id, 0);
  }
  for (const id of order) {
    const b = id % 10 < 7 ? 0 : 1;
    while (g.stats.redeemed < cap && g.players[id].symbols >= brackets[b]) {
      if (!redeem(g, id, b)) break;
    }
  }
}

// Keep previously earned symbols, inventory, free spins and history in the
// same tab. Round a partial pair up to avoid increasing the spend ceiling.
export function migrateV4(g: Game) {
  for (const p of g.players) {
    p.limit /= 2;
    p.used = Math.ceil(p.used / 2);
  }
  return g;
}
