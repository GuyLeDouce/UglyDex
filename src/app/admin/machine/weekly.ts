import type { Player, Result } from './demo';

export type WeekScore = {
  shared?: boolean;
  week: number;
  paid: number;
  free: number;
  won: number;
  spent: number;
  symbols: number;
  stars: number;
  unlocked: number;
  partial: boolean;
};

function add(score: WeekScore, row: Result) {
  const b = row.bundle;
  if (!b || row.mode !== 0 || row.week !== score.week) return;
  if (row.cost) score.paid++;
  else score.free++;
  score.won += b.value;
  score.spent += row.cost;
  score.symbols += b.count;
  score.stars += b.tickets;
  score.unlocked += b.spins;
}

// V4.11 tabs have no counter. Seed once from receipts before the next
// history eviction. Never describe a truncated legacy ledger as a full week.
export function scoreFor(p: Player, week: number): WeekScore {
  if (p.score?.week === week) return p.score;
  const score = {
    week,
    paid: 0,
    free: 0,
    won: 0,
    spent: 0,
    symbols: 0,
    stars: 0,
    unlocked: 0,
    partial: p.history.length >= 100 && p.history.at(-1)?.week === week,
  };
  for (const row of p.history) add(score, row);
  return score;
}

export function trackReceipt(p: Player, row: Result, week: number) {
  p.score = scoreFor(p, week);
  add(p.score, row);
}

export function collectorComplete(p: Player) {
  return (
    p.used >= p.limit &&
    !p.weeklyFree &&
    !p.weeklyExtra &&
    !p.bonus[0] &&
    !p.tierSpins.some(Boolean)
  );
}

export function shareText(s: WeekScore) {
  const n = (i: number) => i.toLocaleString('en-US');
  return [
    'I survived the Malformed Machine 👀',
    'Week ' +
      s.week +
      ' • ' +
      (s.partial ? 'Recorded spins' : 'Collector') +
      ' • Simulated',
    n(s.won) + ' $CHARM won (' + n(s.won - s.spent) + ' net)',
    n(s.symbols) +
      ' SQUIG symbol' +
      (s.symbols === 1 ? '' : 's') +
      ' • ' +
      n(s.stars) +
      ' FREE symbol' +
      (s.stars === 1 ? '' : 's') +
      ' • ' +
      n(s.unlocked) +
      ' free spins unlocked',
    'UglyDex • @SquigsNFT',
  ].join('\n');
}

export function creditShare(p: Player, week: number) {
  const score = scoreFor(p, week);
  if (score.shared || !collectorComplete(p)) return false;
  p.score = { ...score, shared: true };
  p.bonus[0]++;
  return true;
}
