// V4.4 sandbox. Fixtures use the Jan 1 public tier distribution and listing prices.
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
export const packages = [
  'Low',
  'Classic',
  'High',
  'Extreme',
  'Starter',
] as const;
export type Upgrade = 0 | 1 | 2 | 3 | 4;
export const order: Upgrade[] = [4, 0, 1, 2, 3];
export const classic = 1;
export const costs = [2600, fees[0], 10000, 30000, 500];
// Cash prizes ordered by payout. The floor absorbs the difference when
// First Three Boost multiplies the two SQUIG weights by five.
const profiles = [
  {
    cash: [1250, 1800, 2750, 3500, 5000, 10000, 25000],
    weights: [150, 430, 50, 15, 4, 1],
    free: [1500, 20],
    single: [1500, 15],
    triple: 2500,
  },
  {
    cash: [1500, 2500, 6000, 10000, 20000, 50000, 100000],
    weights: [220, 260, 70, 15, 4, 1],
    free: [2000, 60],
    single: [2500, 15],
    triple: 5000,
  },
  {
    cash: [3500, 6000, 13000, 20000, 40000, 100000, 200000],
    weights: [220, 140, 65, 25, 8, 2],
    free: [4000, 80],
    single: [6000, 16],
    triple: 10000,
  },
] as const;
type Prize = { value: number; weight: number; level: number } & (
  | { kind: 'cash' | 'free' }
  | { kind: 'squig'; count: number; ticket?: boolean; guaranteed?: boolean }
);
const extreme: Prize[] = [
  [450, 2500, 1],
  [250, 5000, 1],
  [150, 0, 1],
  [80, 10000, 2],
  [50, 15000, 3],
  [15, 0, 5],
  [5, 0, 10],
].map(([weight, value, count]) => ({
  kind: 'squig',
  guaranteed: true,
  weight,
  value,
  count,
  level: count === 1 ? 2 : 3,
  ticket: value === 0 && count === 1,
}));
const collector = (boost: boolean, t: Upgrade): Prize[] => {
  if (t === 3) return extreme;
  if (t === 4) {
    const w = boost ? 20 : 4;
    return [
      cash(100, 479 - w, 0),
      cash(250, 180, 0),
      cash(550, 300, 1),
      cash(1000, 30, 1),
      cash(2500, 5, 2),
      cash(5000, 1, 3),
      { ...ticket, level: 2, weight: 5, value: 100 },
      { kind: 'squig', value: 100, weight: w, count: 1, level: 2 },
    ];
  }
  const profile = profiles[t],
    multiplier = boost ? 5 : 1;
  const levels = [0, 0, 1, 1, 2, 2, 3];
  const other = [
    ...profile.weights.map((weight, i) =>
      cash(profile.cash[i + 1], weight, levels[i + 1]),
    ),
    {
      ...ticket,
      value: profile.free[0],
      weight: profile.free[1],
      level: 1,
    },
    {
      value: profile.single[0],
      weight: profile.single[1] * multiplier,
      level: 2,
      kind: 'squig' as const,
      count: 1,
    },
    {
      value: profile.triple,
      weight: 2 * multiplier,
      level: 3,
      kind: 'squig' as const,
      count: 3,
    },
  ];
  return [
    cash(
      profile.cash[0],
      1000 - other.reduce((n, p) => n + p.weight, 0),
      levels[0],
    ),
    ...other,
  ];
};
export const offers = packages.map((_, idx) => ({
  boosted: collector(true, idx as Upgrade),
  standard: collector(false, idx as Upgrade),
}));
export const { boosted, standard } = offers[classic];
export const unlimited = [
  cash(100, 450, 0),
  cash(500, 310, 0),
  cash(750, 130, 1),
  cash(2000, 45, 2),
  cash(8000, 5, 3),
  ticket,
];
const hasTicket = (p: Prize) =>
  p.kind === 'free' || (p.kind === 'squig' && !!p.ticket);
export function label(p: Prize, first = false) {
  if (p.kind === 'cash') return money(p.value);
  const count =
    p.kind === 'squig'
      ? p.count === 1 && first && !p.guaranteed
        ? 2
        : p.count
      : 0;
  const icon = count
    ? count + ' SQUIG symbol' + (count === 1 ? '' : 's')
    : 'FREE symbol';
  return (
    icon +
    (count && hasTicket(p) ? ' + FREE symbol' : '') +
    (p.value ? ' + ' + money(p.value) : '')
  );
}
export function summary(table: Prize[], cost: number) {
  const pct = (match: (p: Prize) => boolean) =>
    table.reduce((n, p) => n + (match(p) ? p.weight : 0), 0) / 10;
  return {
    loss: pct((p) => p.value < cost),
    maxLoss: cost - Math.min(...table.map((p) => p.value)),
    legendary: pct((p) => p.level === 3),
    rare: pct((p) => p.level === 2),
    win: pct((p) => p.value > cost),
    symbol: pct((p) => p.kind === 'squig'),
    free: pct(hasTicket),
    max: Math.max(...table.map((p) => p.value)),
  };
}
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
  packages: packages.map(() => 0),
  wins: 0,
});
const month = () => ({
  modes: [stats(), stats()],
  active: [] as number[],
  redeemed: 0,
  spent: 0,
  listingValue: 0,
  protectedIssued: 0,
  protectedSpent: 0,
  income: 0,
  payouts: 0,
  converted: 0,
  exchanges: [0, 0, 0, 0],
});
export type Result = {
  title: string;
  detail: string;
  level: number;
  token?: number;
  symbolCount?: number;
  upgrade?: Upgrade;
  legacyName?: string;
  kind: Prize['kind'] | 'redeem' | 'exchange';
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
      protected: 3,
      extremeUsed: false,
      redemptions: 0,
      request: -1,
      firstHit: true,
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
export function odds(p: Player, mode: Mode, t: Upgrade = classic) {
  return mode
    ? unlimited
    : p.bonus[0]
      ? standard
      : p.used >= boostLength
        ? offers[t].standard
        : offers[t].boosted;
}
export function price(p: Player, mode: Mode, t: Upgrade) {
  return p.bonus[mode] ? 0 : mode ? fees[1] : costs[t];
}
export function block(g: Game, id: number, mode: Mode, t: Upgrade = classic) {
  const p = g.players[id],
    cost = price(p, mode, t);
  if (!mode && cost && p.used >= p.limit) return 'Monthly plays used';
  if (!mode && cost && t === 3 && p.extremeUsed)
    return 'Extreme used this month';
  if (p.balance < cost) return 'Low demo balance';
  if (
    g.reserve + cost <
    Math.max(...odds(p, mode, t).map((prize) => prize.value))
  )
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
export function spin(
  g: Game,
  id: number,
  mode: Mode,
  forced = -1,
  t: Upgrade = classic,
) {
  if (block(g, id, mode, t)) return null;
  const p = g.players[id],
    table = odds(p, mode, t),
    s = g.stats.modes[mode];
  const prize = table[forced < 0 ? draw(table) : forced];
  if (!prize) return null;
  const cost = price(p, mode, t);
  const first = p.firstHit && !(prize.kind === 'squig' && prize.guaranteed);
  // One fifth of boosted hits are the ordinary transferable odds. The
  // other four fifths are bonus odds and only redeemable for a Squig.
  const boostedOnly =
    prize.kind === 'squig' &&
    cost > 0 &&
    t < 3 &&
    p.used < boostLength &&
    Math.random() < 0.8;
  const count =
    prize.kind === 'squig'
      ? first && prize.count === 1
        ? 2
        : prize.count
      : undefined;
  if (cost) {
    s.paid++;
    if (!mode) {
      if (t === 3) p.extremeUsed = true;
      p.used++;
      s.packages[t]++;
      if (prize.value > cost) s.wins++;
    }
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
  if (hasTicket(prize)) {
    s.tickets++;
    p.tickets[mode]++;
    if (p.tickets[mode] === 3) {
      p.tickets[mode] = 0;
      p.bonus[mode] += 5;
      detail = '+5 free spins · ' + names[mode];
    } else detail = p.tickets[mode] + ' / 3 collected · ' + names[mode];
  }
  if (count && prize.kind === 'squig') {
    const locked = boostedOnly ? count : count - prize.count;
    p.protected += locked;
    g.stats.protectedIssued += locked;
    p.firstHit = false;
    p.symbols += count;
    s.squigs += count;
    detail =
      (prize.ticket ? detail + ' · ' : '') +
      p.symbols +
      ' total · ' +
      p.protected +
      ' protected';
  }
  if (!mode && cost && prize.kind !== 'cash')
    detail += ' · Net ' + money(prize.value - cost);
  return record(g, id, {
    title: label(prize, first),
    upgrade: !mode && cost ? t : undefined,
    symbolCount: count,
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
  if (
    !items.length ||
    g.stats.redeemed >= cap ||
    p.symbols < cost ||
    ahead(g, id)
  )
    return null;
  const used = Math.min(cost, p.protected);
  p.protected -= used;
  g.stats.protectedSpent += used;
  p.redemptions++;
  p.request = -1;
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
  for (const p of g.players) {
    p.used = 0;
    p.extremeUsed = false;
  }
}

export const rates = [
  [1, 5000],
  [3, 17500],
  [5, 32500],
  [10, 75000],
] as const;
export const available = (p: Player) => p.symbols - p.protected;
export function liability(p: Player) {
  let n = available(p),
    value = 0;
  for (const [cost, payout] of [...rates].reverse()) {
    value += Math.floor(n / cost) * payout;
    n %= cost;
  }
  return value;
}
export function convert(g: Game, id: number, b: number) {
  const rate = rates[b],
    p = g.players[id];
  if (!rate || !p || available(p) < rate[0] || g.reserve < rate[1]) return null;
  const [cost, value] = rate;
  p.symbols -= cost;
  p.balance += value;
  g.reserve -= value;
  if (p.symbols < brackets[p.request]) p.request = -1;
  g.stats.exchanges[b]++;
  g.stats.payouts += value;
  g.stats.converted += cost;
  return record(g, id, {
    title: '+' + money(value),
    kind: 'exchange',
    mode: 0,
    cost: 0,
    level: b >= 2 ? 3 : 2,
    detail: cost + ' exchangeable spent · ' + p.symbols + ' left',
    forced: false,
  });
}
export function request(g: Game, id: number, b: number) {
  const p = g.players[id];
  if (b === -1 || p.symbols >= brackets[b]) p.request = b;
}
export function ahead(g: Game, id: number) {
  const p = g.players[id];
  return g.players.some(
    (q) =>
      q.redemptions < p.redemptions &&
      q.symbols >= brackets[q.request] &&
      inventory(g, q.request).length > 0,
  );
}
export function settle(g: Game) {
  while (g.stats.redeemed < cap) {
    const eligible = g.players
      .map((p, id) => ({ p, id }))
      .filter(
        ({ p }) =>
          p.symbols >= brackets[p.request] && inventory(g, p.request).length,
      );
    if (!eligible.length) break;
    const min = Math.min(...eligible.map(({ p }) => p.redemptions));
    const pool = eligible.filter(({ p }) => p.redemptions === min);
    const { p, id } = pool[Math.floor(Math.random() * pool.length)];
    if (!redeem(g, id, p.request)) break;
  }
}
export function simulate(g: Game, t: Upgrade | 'mixed' = classic) {
  const ids = g.players.map((_, i) => i);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  for (const id of ids) {
    const p = g.players[id];
    for (let n = 0; n < 500; n++) {
      let risk = t;
      if (risk === 'mixed') {
        const r = Math.random();
        risk =
          !p.extremeUsed && !p.used && p.balance >= 30000
            ? 3
            : r < 0.25
              ? 0
              : r < 0.85
                ? 1
                : 2;
        while (risk !== 4 && costs[risk] > p.balance)
          risk = risk === 0 ? 4 : risk === 2 ? 1 : 0;
      }
      if (!spin(g, id, 0, -1, risk)) break;
    }
  }
  for (const id of ids) {
    const p = g.players[id];
    if (p.request >= 0) continue;
    // Stable community preferences across months, independent of tier order.
    const goal = (id * 17 + 11) % 40;
    if (t === 'mixed' && goal < 10) {
      const rate = goal < 2 ? 0 : goal < 6 ? 1 : goal < 8 ? 2 : 3;
      while (convert(g, id, rate)) {
        /* spend whole bundles */
      }
    } else
      request(
        g,
        id,
        t === 'mixed'
          ? goal < 30
            ? 0
            : goal < 36
              ? 1
              : goal < 38
                ? 2
                : 3
          : id % 10 < 7
            ? 0
            : 1,
      );
  }
  settle(g);
  if (t === 'mixed')
    for (const id of ids) {
      const p = g.players[id];
      if (p.request < 0 || Math.random() >= 0.5) continue;
      while (available(p) >= 5 && convert(g, id, available(p) >= 10 ? 3 : 2)) {
        /* optional currency fallback */
      }
    }
}
export function migrateV43(g: Game) {
  for (const p of g.players) {
    p.protected = p.symbols;
    p.request = -1;
    p.redemptions = p.history.filter((r) => r.kind === 'redeem').length;
    p.extremeUsed = p.history.some(
      (r) => r.month === g.month && r.upgrade === 3,
    );
  }
  for (const m of [g.stats, ...g.previous]) {
    Object.assign(m, {
      protectedIssued: 0,
      protectedSpent: 0,
      income: 0,
      payouts: 0,
      converted: 0,
      exchanges: [0, 0, 0, 0],
    });
    for (const s of m.modes)
      s.packages = packages.map((_, i) => s.packages?.[i] ?? 0);
  }
  return g;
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

// V4.1 did not record upgrade metrics. Keep earlier activity separate.
export function upgradeLedger(g: Game) {
  for (const p of g.players)
    p.firstHit =
      p.symbols === 3 &&
      !p.history.some((r) => r.kind === 'squig' || r.kind === 'redeem');
  for (const s of g.stats.modes) {
    s.packages = packages.map(() => 0);
    s.wins = 0;
  }
  return g;
}

// Preserve original V4.2 history labels. Count only V4.3 turns in the risk breakdown.
export function migrateV42(g: Game) {
  for (const p of g.players)
    for (const row of p.history)
      if (row.upgrade !== undefined) {
        row.legacyName = ['Classic', 'Plus', 'Max'][row.upgrade];
        delete row.upgrade;
      }
  const s = g.stats.modes[0];
  s.packages = packages.map(() => 0);
  s.wins = 0;
  return g;
}

// Rounded 30-day earnings from the Jan 1 public holding tiers. Private
// scores estimated at the observed mean. Only anonymous tier means ship.
export function creditIncome(g: Game) {
  if (g.stats.income) return;
  for (const p of g.players) {
    const amount = [1142, 4866, 9878, 20191, 32817, 111922][
      p.limit / boostLength - 1
    ];
    p.balance += amount;
    g.stats.income += amount;
  }
}
