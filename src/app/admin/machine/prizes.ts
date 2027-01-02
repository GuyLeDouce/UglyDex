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
const common: Row[] = [
  [700, 1],
  [240, 2],
  [20, 0, 0, 1],
  [20, 1, 0, 1],
  [15, 2, 0, 1],
  [5, 0, 0, 2],
];
const uncommon: Row[] = [
  [320, 2],
  [370, 3],
  [50, 0, 0, 1],
  [130, 2, 0, 1],
  [25, 0, 0, 2],
  [35, 3, 0, 2],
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
// Low, Classic, High, Extreme, Starter. Keep V4.4 jackpot ceilings.
const values = [
  [0, 200, 850, 2800, 10000, 25000],
  [0, 500, 2000, 5500, 25000, 100000],
  [0, 1500, 6000, 13000, 50000, 200000],
  [0, 2500, 5000, 10000, 15000, 15000],
  [0, 50, 125, 550, 2500, 5000],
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
  prize(2, 450000, 2500, 1, 0, false, true),
  prize(2, 250000, 5000, 1, 0, false, true),
  prize(2, 150000, 0, 1, 1, false, true),
  prize(3, 30000, 10000, 2, 0, false, true),
  prize(3, 45000, 15000, 3, 2, false, true),
  prize(3, 70000, 0, 5, 3, false, true),
  prize(3, 5000, 15000, 10, 5, true, true),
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
  // FREE always pays five Classic spins per three stars. Limit star
  // frequency at the lower fees without removing any capsule combination.
  const ticketDivisor = t === 4 ? 16 : t === 0 ? 4 : 1;
  return pools.flatMap((rows, level) => {
    const adjusted = rows.map(([weight]) => weight);
    rows.forEach(([weight, , count, stars], index) => {
      if (!stars || ticketDivisor === 1) return;
      const target = rows.findIndex(
        ([, , symbols, free]) => !free && (symbols ?? 0) === (count ?? 0),
      );
      if (target < 0) return; // Keep unique jackpots intact.
      const shift = weight - Math.ceil(weight / ticketDivisor);
      adjusted[index] -= shift;
      adjusted[target] += shift;
    });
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
// Unlimited never issues SQUIGs. Keep its free-spin ladder independent.
export const unlimited = [
  prize(0, 478000, 100),
  prize(0, 250000, 500),
  prize(1, 140000, 750),
  prize(2, 40000, 2000),
  prize(3, 5000, 8000, 0, 2, true),
  prize(1, 60000, 0, 0, 1),
  prize(0, 10000, 100, 0, 1),
  prize(1, 10000, 500, 0, 1),
  prize(1, 5000, 0, 0, 2),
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
