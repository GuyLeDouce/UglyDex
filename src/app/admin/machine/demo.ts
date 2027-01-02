import { trackReceipt, type WeekScore } from './weekly';
// V4.9 sandbox. Fixtures use the Jan 1 public tier distribution and listing prices.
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
export const defaultCap = 4;
export const maxCap = 12;
export function setCap(g: Game, n: number) {
  if (!Number.isInteger(n) || n < g.stats.redeemed || n > maxCap) return false;
  g.cap = n;
  return true;
}
export const startingReserve = 5000000;
import {
  weeklyGift,
  freeCollector,
  collector,
  draw,
  unlimited,
  type Prize,
} from './prizes';
export { freeCollector, draw, summary, unlimited } from './prizes';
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
export const offers = packages.map((_, idx) => ({
  boosted: collector(true, idx as Upgrade),
  standard: collector(false, idx as Upgrade),
}));
export const { boosted, standard } = offers[classic];
export function label(p: Prize, first = false) {
  const n = p.count + (first && p.count === 1 && !p.guaranteed ? 1 : 0);
  return [
    p.value && money(p.value),
    n && n + ' SQUIG',
    p.tickets && p.tickets + ' FREE',
  ]
    .filter(Boolean)
    .join(' + ');
}
export type Bundle = {
  value: number;
  count: number;
  tickets: number;
  spins: number;
  jackpot: boolean;
  startTickets: number;
  startSymbols: number;
  startFree: number;
  rewardTier?: Upgrade;
};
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
const tierCounts = () => packages.map(() => 0);
const banks = () => ({ tierTickets: tierCounts(), tierSpins: tierCounts() });
const economy = () => ({
  tierPlayed: tierCounts(),
  tierIssued: tierCounts(),
  entries: [] as number[],
  closed: false,
  outcome: '',
  dipRevenue: 0,
  dipItem: null as null | { id: string; token: number; price: number },
  shopRevenue: 0,
  funding: 0,
  welcomePaid: 0,
  boosts: 0,
});
const week = () => ({
  ...economy(),
  modes: [stats(), stats()],
  active: [] as number[],
  redeemed: 0,
  spent: 0,
  listingValue: 0,
  income: 0,
  payouts: 0,
  converted: 0,
  weekly: 0,
  guarantees: 0,
  cosmetics: 0,
  exchanges: [0, 0, 0, 0],
});
export type Result = {
  title: string;
  detail: string;
  level: number;
  token?: number;
  symbolCount?: number;
  bundle?: Bundle;
  upgrade?: Upgrade;
  legacyName?: string;
  kind: Prize['kind'] | 'redeem' | 'exchange' | 'award' | 'style' | 'dip';
  mode: Mode;
  cost: number;
  week?: number;
  month?: number; // Pre-weekly history only.
  balance: number;
  forced: boolean;
};
const perks = () => ({
  weeklyFree: true,
  dry: 0,
  hit: false,
  turns: 0,
  legend: false,
  jackpot: false,
  styles: [] as number[],
  style: -1,
});
export const styles = ['Acid bloom', 'Ice storm', 'Solar flare'];
export function styleMachine(g: Game, id: number, style: number) {
  const p = g.players[id];
  if (!p || !Number.isInteger(style) || style < -1 || style >= styles.length)
    return;
  if (style >= 0 && !p.styles.includes(style)) {
    if (p.symbols < 1) return;
    p.symbols--;
    g.stats.cosmetics++;
    p.styles.push(style);
    if (p.symbols < brackets[p.request]) p.request = -1;
    record(g, id, {
      title: styles[style],
      detail: '1 SQUIG · Cabinet finish',
      kind: 'style',
      mode: 0,
      cost: 0,
      level: 1,
      forced: false,
    });
  }
  p.style = style;
}
// One new and one founding example per tier. Use synthetic holdings only.
function profile(limit: number, id: number) {
  const min = [1, 6, 16, 31, 51, 101][limit - 1];
  return {
    ...banks(),
    holding: min + (id % [5, 10, 15, 20, 50, 100][limit - 1]),
    founder: id !== 0,
    welcomed: false,
    weeklyExtra: limit + 1,
    earned: 0,
    dipWins: 0,
    owned: [] as number[],
    equipped: [] as number[],
    portrait: pool[0],
  };
}
export function fresh() {
  const players = [12, 8, 7, 3, 6, 4].flatMap((n, i) =>
    Array.from({ length: n }, (_, index) => ({
      ...profile(i + 1, index),
      limit: i + 1,
      used: 0,
      ...perks(),
      balance: 120000,
      symbols: 0,
      extremeUsed: false,
      redemptions: 0,
      request: -1,
      firstHit: true,
      tickets: [0, 0],
      bonus: [0, 0],
      history: [] as Result[],
      score: undefined as WeekScore | undefined,
    })),
  );
  return {
    players,
    reserve: startingReserve,
    cap: defaultCap,
    week: 1,
    stats: week(),
    previous: [] as ReturnType<typeof week>[],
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
export function welcome(g: Game, id: number) {
  const p = g.players[id];
  if (!p || p.welcomed || g.reserve < 500) return false;
  p.welcomed = true;
  p.balance += 500;
  g.reserve -= 500;
  g.stats.welcomePaid += 500;
  p.bonus[0] += 5;
  return true;
}
export const threshold = (p: Player) =>
  p.earned < 2 ? 1 : p.earned < 5 ? 2 : 3;
export const boost = (p: Player) => Math.min(25, p.holding - 1);
export const rewardTier = (t: Upgrade): Upgrade => (t === 3 ? 2 : t);
export function migrateV491(g: Game) {
  for (const p of g.players) Object.assign(p, banks());
  for (const s of [g.stats, ...g.previous])
    Object.assign(s, { tierPlayed: tierCounts(), tierIssued: tierCounts() });
  return g;
}
export function odds(p: Player, mode: Mode, t: Upgrade = classic) {
  return mode
    ? unlimited
    : p.weeklyFree
      ? weeklyGift
      : !p.weeklyExtra && p.tierSpins[t]
        ? offers[t].standard
        : p.weeklyExtra || p.bonus[0]
          ? freeCollector
          : p.used >= boostLength
            ? boostedCash(p, offers[t].standard)
            : boostedCash(p, offers[t].boosted);
}
function boostedCash(p: Player, table: Prize[]) {
  const pct = boost(p);
  return pct
    ? table.map((r) =>
        r.jackpot
          ? r
          : { ...r, value: r.value + Math.floor((r.value * pct) / 100) },
      )
    : table;
}
export function freeTurns(p: Player, mode: Mode, t: Upgrade = classic) {
  const weekly = mode === 0 ? Number(p.weeklyFree) + p.weeklyExtra : 0;
  const tier = mode === 0 && !weekly && p.tierSpins[t] > 0 ? t : undefined;
  const banked = tier === undefined ? p.bonus[mode] : p.tierSpins[tier];
  return { weekly, banked, total: weekly + banked, tier };
}
export function meter(p: Player, mode: Mode, t: Upgrade) {
  return mode || freeTurns(p, mode, t).total
    ? p.tickets[mode]
    : p.tierTickets[t];
}
// Keep paid replay on its original risk. A new award takes priority,
// but an unrelated bank never replaces a paid choice.
export function replay(g: Game, id: number, mode: Mode, choice?: Upgrade) {
  const p = g.players[id],
    last = p.history[0];
  const original = last?.upgrade ?? classic;
  const earned = last?.bundle?.spins ? last.bundle.rewardTier : undefined;
  const resume = last?.cost
    ? (earned ?? original)
    : p.tierSpins[original]
      ? original
      : (order.find((i) => p.tierSpins[i] > 0) ?? original);
  const risk = mode ? classic : (choice ?? resume);
  const turns = freeTurns(p, mode, risk);
  const finished = last?.cost === 0 && !turns.total;
  const reason = finished ? 'Free spins complete' : block(g, id, mode, risk);
  const prefix =
    turns.tier === undefined ? 'Play free spin' : packages[risk] + ' free spin';
  return {
    ...turns,
    risk,
    fee: price(p, mode, risk),
    reason,
    label: reason
      ? ''
      : turns.total
        ? prefix + ' · ' + turns.total + ' left'
        : (mode ? 'Spin again' : 'Spin again · ' + packages[risk]) +
          ' · ' +
          money(price(p, mode, risk)),
  };
}
export function price(p: Player, mode: Mode, t: Upgrade) {
  return freeTurns(p, mode, t).total ? 0 : mode ? fees[1] : costs[t];
}
export function block(g: Game, id: number, mode: Mode, t: Upgrade = classic) {
  const p = g.players[id],
    cost = price(p, mode, t);
  if (!mode && cost && p.used >= p.limit) return 'Weekly plays used';
  if (!mode && cost && t === 3 && p.extremeUsed)
    return 'Extreme used this week';
  if (p.balance < cost) return 'Low demo balance';
  if (
    g.reserve + cost <
    Math.max(...odds(p, mode, t).map((prize) => prize.value))
  )
    return 'Reserve too low';
  return '';
}
function record(g: Game, id: number, result: Omit<Result, 'balance' | 'week'>) {
  const p = g.players[id];
  if (!g.stats.active.includes(id)) g.stats.active.push(id);
  const row = { ...result, week: g.week, balance: p.balance };
  trackReceipt(p, row, g.week);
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
  const index = forced < 0 ? draw(table) : forced;
  const prize = table[index];
  if (!prize) return null;
  const cost = price(p, mode, t);
  const { tier } = freeTurns(p, mode, t);
  const award = cost && !mode ? rewardTier(t) : undefined;
  const startTickets = meter(p, mode, t);
  const weekly = mode === 0 && (p.weeklyFree || p.weeklyExtra > 0);
  const extra =
    cost && !mode
      ? prize.value -
        (p.used >= boostLength ? offers[t].standard : offers[t].boosted)[index]
          .value
      : 0;
  g.stats.boosts += extra;
  const first = p.firstHit && !prize.guaranteed;
  const count = prize.count + Number(first && prize.count === 1);
  if (cost) {
    s.paid++;
    if (!mode) {
      if (t === 3) p.extremeUsed = true;
      p.used++;
      s.packages[t]++;
      if (prize.value > cost) s.wins++;
    }
  } else {
    if (weekly) {
      if (p.weeklyFree) p.weeklyFree = false;
      else p.weeklyExtra--;
      g.stats.weekly++;
    } else if (tier !== undefined) {
      p.tierSpins[tier]--;
      g.stats.tierPlayed[tier]++;
    } else p.bonus[mode]--;
    s.free++;
  }
  p.turns++;
  if (prize.level === 3) p.legend = true;
  if (prize.jackpot) p.jackpot = true;
  if (forced >= 0) s.forced++;
  s.inflow += cost;
  s.outflow += prize.value;
  p.balance += prize.value - cost;
  g.reserve += cost - prize.value;
  const startSymbols = p.symbols,
    startFree = award === undefined ? p.bonus[mode] : p.tierSpins[award];
  const total = startTickets + prize.tickets,
    spins = Math.floor(total / 3) * 5;
  if (award !== undefined) {
    p.tierTickets[t] = total % 3;
    p.tierSpins[award] += spins;
    g.stats.tierIssued[award] += spins;
  } else {
    p.tickets[mode] = total % 3;
    p.bonus[mode] += spins;
  }
  s.tickets += prize.tickets;
  if (count) {
    p.firstHit = false;
    p.hit = true;
    p.dry = 0;
    p.symbols += count;
    p.earned += count;
    s.squigs += count;
  }
  const detail = [
    weekly && 'Weekly free spin',
    extra && 'Includes ' + money(extra) + ' holder boost',
    tier !== undefined && packages[tier] + ' free spin',
    spins &&
      '+' +
        spins +
        (award === undefined ? '' : ' ' + packages[award]) +
        ' free spins',
    'Net ' + money(prize.value - cost),
  ]
    .filter(Boolean)
    .join(' · ');
  return record(g, id, {
    title: label(prize, first),
    bundle: {
      value: prize.value,
      count,
      tickets: prize.tickets,
      spins,
      jackpot: prize.jackpot,
      startTickets,
      startSymbols,
      startFree,
      rewardTier: award,
    },
    upgrade: !mode && cost ? t : tier,
    symbolCount: count || undefined,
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
export const dipPrice = 30000;
export function reserved(g: Game) {
  return (
    !g.stats.closed && g.stats.redeemed < g.cap && inventory(g, 0).length > 0
  );
}
export function slots(g: Game) {
  return g.cap - g.stats.redeemed - Number(reserved(g));
}
export function available(g: Game, b: number) {
  return inventory(g, b).length - Number(b === 0 && reserved(g));
}
export function enterDip(g: Game, id: number) {
  const p = g.players[id];
  if (
    !p ||
    !reserved(g) ||
    p.balance < dipPrice ||
    g.stats.entries.includes(id)
  )
    return false;
  g.stats.entries.push(id);
  if (!g.stats.active.includes(id)) g.stats.active.push(id);
  return true;
}
export function eligibleDip(g: Game) {
  return g.stats.entries.filter((i) => g.players[i].balance >= dipPrice);
}
// One close per week. Remove the hold BEFORE settling the queue, even on no sale.
export function closeDip(g: Game) {
  const s = g.stats;
  if (s.closed) return;
  const canSell = reserved(g);
  s.closed = true;
  const ids = eligibleDip(g);
  if (canSell && ids.length) {
    const fewest = Math.min(...ids.map((i) => g.players[i].dipWins));
    const pool = ids.filter((i) => g.players[i].dipWins === fewest);
    const id = pool[Math.floor(Math.random() * pool.length)];
    const p = g.players[id],
      stock = inventory(g, 0);
    const item = stock[Math.floor(Math.random() * stock.length)];
    p.dipWins++;
    p.balance -= dipPrice;
    g.reserve += dipPrice;
    s.dipRevenue = dipPrice;
    s.dipItem = item;
    s.redeemed++;
    s.listingValue += item.price;
    g.stock.splice(g.stock.indexOf(item), 1);
    s.outcome = 'Demo ' + (id + 1) + ' won Squig ' + item.id;
    record(g, id, {
      title: 'Lucky Dip · Squig ' + item.id,
      kind: 'dip',
      token: item.token,
      level: 3,
      mode: 0,
      cost: dipPrice,
      detail: money(dipPrice) + ' · Simulated',
      forced: false,
    });
  } else {
    const reason =
      s.redeemed >= g.cap
        ? 'No capacity'
        : !inventory(g, 0).length
          ? 'No eligible stock'
          : !s.entries.length
            ? 'No entries'
            : 'No funded entries';
    s.outcome =
      reason +
      ' · No charge' +
      (s.redeemed < g.cap ? ' · Vault gets all remaining slots' : '');
  }
  settle(g);
}
export function redeem(g: Game, id: number, b: number) {
  const p = g.players[id],
    cost = brackets[b],
    items = inventory(g, b);
  if (
    !items.length ||
    !slots(g) ||
    !available(g, b) ||
    p.symbols < cost ||
    ahead(g, id)
  )
    return null;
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
  if (g.stats.closed) settle(g);
  else closeDip(g);
  // Close the old week before rolling over. Participation means at least
  // one Collector turn. The weekly free turn is always used first.
  g.players.forEach((p, id) => {
    const target = threshold(p);
    if (!p.weeklyFree && !p.hit) p.dry++;
    if (!p.weeklyFree && !p.hit && p.dry >= target) {
      p.earned++;
      p.symbols++;
      p.dry = 0;
      g.stats.guarantees++;
      g.stats.modes[0].squigs++;
      record(g, id, {
        kind: 'award',
        level: 2,
        mode: 0,
        cost: 0,
        forced: false,
        title: '+1 SQUIG',
        detail:
          target === 1
            ? 'First Two · Active week without a drop'
            : target + ' active weeks without a drop',
      });
    }
    p.weeklyFree = true;
    p.weeklyExtra = p.limit + 1;
    p.hit = false;
  });
  g.previous = [g.stats, ...g.previous.slice(0, 51)];
  g.week++;
  g.stats = week();
  for (const p of g.players) {
    p.used = 0;
    p.score = undefined;
    p.extremeUsed = false;
  }
}

export const rates = [
  [1, 5000],
  [3, 17500],
  [5, 32500],
  [10, 75000],
] as const;
export function liability(p: Player) {
  let n = p.symbols,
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
  if (!rate || !p || p.symbols < rate[0] || g.reserve < rate[1]) return null;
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
    detail: cost + ' SQUIG spent · ' + p.symbols + ' left',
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
      available(g, q.request) > 0,
  );
}
export function settle(g: Game) {
  while (slots(g) > 0) {
    const eligible = g.players
      .map((p, id) => ({ p, id }))
      .filter(
        ({ p }) =>
          p.symbols >= brackets[p.request] && available(g, p.request) > 0,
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
    welcome(g, id);
    if (t === 'mixed' && Math.random() < 0.8) enterDip(g, id);
  }
  if (t === 'mixed') closeDip(g);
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
      const bank = order.find((i) => p.tierSpins[i] > 0);
      if (!spin(g, id, 0, -1, bank ?? risk)) break;
    }
  }
  for (const id of ids) {
    const p = g.players[id];
    if (p.request >= 0) continue;
    // Stable community preferences across weeks, independent of tier order.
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
      while (p.symbols >= 5 && convert(g, id, p.symbols >= 10 ? 3 : 2)) {
        /* optional currency fallback */
      }
    }
}
export function migrateV43(g: Game) {
  for (const p of g.players) {
    p.request = -1;
    p.redemptions = p.history.filter((r) => r.kind === 'redeem').length;
    p.extremeUsed = p.history.some(
      (r) =>
        (r.week ?? r.month) ===
          (g.week ?? (g as Game & { month?: number }).month) && r.upgrade === 3,
    );
  }
  for (const m of [g.stats, ...g.previous]) {
    Object.assign(m, {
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
    const monthlyEstimate = [1142, 4866, 9878, 20191, 32817, 111922][
      p.limit - 1
    ];
    const amount = Math.round((monthlyEstimate * 7) / 30);
    p.balance += amount;
    g.stats.income += amount;
  }
}

// Older ledgers spent protected symbols first. A redemption cost at least
// five, so the three welcome symbols are gone after the first redemption.
export function migrateV45(g: Game) {
  for (const p of g.players) {
    const legacy = p as Player & { protected?: number };
    const grant = p.redemptions
      ? 0
      : Math.min(3, legacy.protected ?? p.symbols, p.symbols);
    p.symbols -= grant;
    delete legacy.protected;
    if (p.symbols < brackets[p.request]) p.request = -1;
    for (const row of p.history) {
      row.detail = row.detail
        .replace(/^\d+ protected · /, '')
        .replace('exchangeable spent', 'SQUIG spent');
      if (row.bundle) {
        row.bundle.startSymbols = Math.max(0, row.bundle.startSymbols - grant);
        delete (row.bundle as Bundle & { locked?: number }).locked;
      }
    }
  }
  for (const m of [g.stats, ...g.previous]) {
    const legacy = m as typeof m & {
      protectedIssued?: number;
      protectedSpent?: number;
    };
    delete legacy.protectedIssued;
    delete legacy.protectedSpent;
  }
  return g;
}

export function migrateV46(g: Game) {
  g.cap = defaultCap;
  g.reserve += startingReserve - 1000000;
  for (const m of [g.stats, ...g.previous])
    Object.assign(m, { weekly: 0, guarantees: 0, cosmetics: 0 });
  for (const p of g.players)
    Object.assign(p, perks(), {
      hit: p.history.some(
        (r) =>
          (r.week ?? r.month) ===
            (g.week ?? (g as Game & { month?: number }).month) &&
          !!r.symbolCount,
      ),
      turns: p.history.filter((r) => r.bundle).length,
      legend: p.history.some((r) => r.bundle && r.level === 3),
      jackpot: p.history.some((r) => r.bundle?.jackpot),
    });
  return g;
}

// Start a fresh weekly accounting period without reissuing past prizes.
// Keep balances, banked turns, tickets, inventory, requests and history.
export function migrateV47(g: Game) {
  g.week = 1;
  g.stats = week();
  g.previous = [];
  delete (g as Game & { month?: number }).month;
  g.players.forEach((p) => {
    p.limit = p.limit / 3;
    p.used = 0;
    p.score = undefined;
    p.extremeUsed = false;
    p.weeklyFree = true;
    p.weeklyExtra = p.limit + 1;
    p.hit = false;
    p.dry = 0;
    delete (p as Player & { monthlyFree?: boolean }).monthlyFree;
  });
  return g;
}

export function migrateV48(g: Game) {
  for (const s of [g.stats, ...g.previous]) Object.assign(s, economy());
  g.players.forEach((p, i) => {
    // Older histories are bounded. Use the strongest surviving evidence of progress.
    const earned = Math.max(
      p.symbols + p.styles.length + p.redemptions * 5,
      p.history.reduce(
        (n, r) => n + (r.symbolCount ?? (r.kind === 'award' ? 1 : 0)),
        0,
      ),
      p.firstHit ? 0 : 1,
    );
    Object.assign(p, profile(p.limit, i % 5), { earned, founder: true });
  });
  return g;
}

export const mods = [
  ['Venom capsule', 10000, 'Lime shells with violet cores', 'capsule'],
  ['Deep space', 15000, 'Low-pitched crank and pickup sounds', 'audio'],
  ['Aurora', 25000, 'Drifting neon backdrop', 'sky'],
  ['Holo capsule', 50000, 'Prismatic chrome shells', 'capsule'],
  ['Frostbite', 75000, 'Glacial cabinet glow', 'skin'],
  ['My Squig', 150000, 'Pick a portrait for your machine', 'portrait'],
  ['Legendary form', 250000, 'Golden aura and radiant opening', 'skin'],
  [
    'Founding Malfunctions',
    0,
    'Founders only · Violet skin and opening burst',
    'skin',
  ],
] as const;
export function modify(g: Game, id: number, n: number) {
  const p = g.players[id],
    mod = mods[n];
  if (!p || !mod || (!mod[1] && !p.founder)) return;
  const [title, fee, , slot] = mod;
  if (p.equipped.includes(n)) {
    p.equipped = p.equipped.filter((i) => i !== n);
    return;
  }
  if (!p.owned.includes(n)) {
    if (p.balance < fee) return;
    p.balance -= fee;
    g.reserve += fee;
    g.stats.shopRevenue += fee;
    p.owned.push(n);
    record(g, id, {
      title,
      detail: fee ? money(fee) + ' · Modification' : 'Founding skin',
      cost: fee,
      mode: 0,
      level: 1,
      kind: 'style',
      forced: false,
    });
  }
  p.equipped = p.equipped.filter((i) => mods[i][3] !== slot);
  p.equipped.push(n);
}
