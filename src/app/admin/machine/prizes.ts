// One weighted draw chooses a complete bundle. Rarity and conditional
// weights are both per thousand, so the smallest unit is one in a million.
export type Prize = {
  level: number;
  weight: number;
  value: number;
  count: number;
  tickets: number;
  kind: 'cash' | 'free' | 'squig';
  jackpot: boolean;
  guaranteed: boolean;
};
export const scale = 1000000;
type Row = [
  weight: number,
  denomination: number,
  squigs?: number,
  free?: number,
];
// Row 1 is a cash win. Higher-fee tiers trade hit rate for larger amounts.
const common: Row[] = [
  [360, 1],
  [190, 3],
  [50, 0, 0, 1],
  [220, 1, 0, 1],
  [150, 2, 0, 1],
  [30, 0, 0, 2],
];
const uncommon: Row[] = [
  [180, 2],
  [360, 3],
  [25, 0, 0, 1],
  [110, 2, 0, 1],
  [15, 0, 0, 2],
  [240, 3, 0, 2],
  [35, 0, 1],
  [25, 0, 1, 1],
  [10, 2, 1],
];
const rare: Row[] = [
  [150, 3],
  [200, 3, 0, 2],
  [100, 0, 0, 3],
  [150, 0, 1],
  [200, 2, 1],
  [100, 0, 1, 2],
  [50, 0, 2],
  [30, 2, 2],
  [20, 3, 2, 2],
];
const legend: Row[] = [
  [200, 4, 0, 3],
  [250, 3, 2],
  [200, 0, 3, 2],
  [150, 3, 3],
  [100, 4, 3, 3],
  [50, 0, 5],
  [30, 4, 5],
  [15, 4, 5, 5],
  [5, 5, 10, 5],
];
const pools = [common, uncommon, rare, legend];
// Low, Classic, High, Extreme, Starter. Extreme uses its own guaranteed table.
const values = [
  [0, 200, 850, 2800, 12500, 50000],
  [0, 500, 2000, 5500, 35000, 150000],
  [0, 1500, 6000, 13000, 75000, 350000],
  [0, 2500, 5000, 10000, 15000, 15000],
  [0, 50, 125, 550, 5000, 15000],
];
const rarity = [
  [505, 460, 32, 3],
  [575, 385, 37, 3],
  [695, 250, 48, 7],
  [0, 0, 850, 150],
  [867, 125, 7, 1],
];
function prize(
  level: number,
  weight: number,
  value: number,
  count = 0,
  tickets = 0,
  jackpot = false,
  guaranteed = false,
): Prize {
  return {
    level,
    weight,
    value,
    count,
    tickets,
    jackpot,
    guaranteed,
    kind: count ? 'squig' : tickets ? 'free' : 'cash',
  };
}
// Keep Extreme at 85/15 and raise five-symbol drops to 7%.
const extreme = [
  prize(2, 350000, 2500, 1, 0, false, true),
  prize(2, 350000, 32500, 1, 0, false, true),
  prize(2, 150000, 0, 1, 1, false, true),
  prize(3, 30000, 10000, 2, 0, false, true),
  prize(3, 45000, 15000, 3, 2, false, true),
  prize(3, 70000, 0, 5, 3, false, true),
  prize(3, 5000, 1000000, 10, 5, true, true),
];
export function collector(boost: boolean, t: number) {
  if (t === 3) return extreme;
  const weights = [...rarity[t]];
  // Shift Common mass into Rare and Legendary for the first three turns.
  if (boost) {
    const extra = t === 4 ? 20 : 68;
    weights[0] -= extra;
    weights[2] += extra - (t === 4 ? 1 : 8);
    weights[3] += t === 4 ? 1 : 8;
  }
  return pools.flatMap((rows, level) => {
    const adjusted = rows.map(([weight]) => weight);
    if (level === 0) {
      const shift = [-5, 40, 70, 0, 110][t];
      adjusted[0] -= shift;
      adjusted[1] += shift;
    }
    return rows.map(([, denom, count, tickets], index) =>
      prize(
        level,
        weights[level] * adjusted[index],
        values[t][denom],
        count,
        tickets,
        denom === 5,
      ),
    );
  });
}
// Earned free turns use a separate pool to limit repeat spin chains.
// Keeping the same row order lets admins exercise every capsule variant.
const freeWeights = [
  [680, 200, 20, 50, 40, 10],
  [390, 380, 40, 100, 20, 50, 10, 6, 4],
];
export const freeCollector = pools.flatMap((rows, level) =>
  rows.map(([weight, denom, count, tickets], i) =>
    prize(
      level,
      [945, 53, 1, 1][level] * (freeWeights[level]?.[i] ?? weight),
      level === 0 && i === 1 ? 150 : values[4][denom],
      count,
      tickets,
      denom === 5,
    ),
  ),
);
// A monthly turn cannot generate another monthly turn.
export const monthlyGift = freeCollector.map((p, i) => ({
  ...p,
  weight: p.level === 0 ? 945 * [360, 200, 40, 220, 150, 30][i] : p.weight,
  value: Math.max(100, p.value),
}));
// Unlimited never issues SQUIGs. Keep its free-spin ladder independent.
export const unlimited = [
  prize(0, 400000, 50),
  prize(0, 100000, 500),
  prize(1, 270000, 550),
  prize(2, 22000, 1000),
  prize(3, 1000, 25000, 0, 2, true),
  prize(1, 40000, 0, 0, 1),
  prize(0, 110000, 50, 0, 1),
  prize(1, 40000, 625, 0, 1),
  prize(1, 15000, 0, 0, 2),
  prize(2, 2000, 2000, 0, 2),
];
export const percent = (weight: number) => weight / (scale / 100);
export function draw(table: Prize[], random = Math.random()) {
  let roll = Math.floor(random * scale);
  return table.findIndex((p) => (roll -= p.weight) < 0);
}
export function summary(table: Prize[], cost: number) {
  const pct = (match: (p: Prize) => boolean) =>
    percent(table.reduce((n, p) => n + (match(p) ? p.weight : 0), 0));
  return {
    loss: pct((p) => p.value < cost),
    maxLoss: cost - Math.min(...table.map((p) => p.value)),
    legendary: pct((p) => p.level === 3),
    rare: pct((p) => p.level === 2),
    win: pct((p) => p.value > cost),
    symbol: pct((p) => p.count > 0),
    free: pct((p) => p.tickets > 0),
    max: Math.max(...table.map((p) => p.value)),
    multi: pct((p) => p.count + p.tickets + Number(p.value > 0) > 1),
    expectedSymbols: table.reduce((n, p) => n + p.weight * p.count, 0) / scale,
    expectedTickets:
      table.reduce((n, p) => n + p.weight * p.tickets, 0) / scale,
    expectedCash: table.reduce((n, p) => n + p.weight * p.value, 0) / scale,
  };
}
