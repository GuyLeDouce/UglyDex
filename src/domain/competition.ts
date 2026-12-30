import { formatGwei, parseGwei } from 'viem';
import { checkCost, type Plan } from './agent';
import { bump } from './mission';

export type Sample = {
  provider: string;
  block: number;
  base: bigint;
  tip: bigint;
  fill: number;
};
export function summarize(samples: Sample[]) {
  const head = Math.max(...samples.map((s) => s.block));
  const fresh = samples.filter((s) => s.block >= head - 2);
  if (!fresh.length) return null;
  const median = (v: bigint[]) =>
    v.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[
      Math.floor((v.length - 1) / 2)
    ];
  const fill = Math.round(
    (fresh.reduce((n, s) => n + s.fill, 0) * 100) / fresh.length,
  );
  return {
    providers: fresh.map((s) => s.provider),
    block: head,
    fill,
    base: formatGwei(
      median(fresh.filter((s) => s.block === head).map((s) => s.base)),
    ),
    tip: formatGwei(median(fresh.map((s) => s.tip))),
  };
}
export type Market = NonNullable<ReturnType<typeof summarize>>;
export function competitiveTip(hint: bigint, market: Market | null) {
  if (!market || market.fill < 50) return hint;
  const recent = parseGwei(market.tip);
  const target = market.fill >= 80 ? (recent * 3n + 1n) / 2n : recent;
  // Limit outliers relative to the node estimate, even when P75 is extreme.
  const limit = (hint > 0n ? hint : 100000n) * (market.fill >= 80 ? 3n : 2n);
  return target > limit ? limit : target > hint ? target : hint;
}
// Only fixed, independently reproducible tiers may be signed or submitted.
export const tiers = [25, 50, 100] as const;
export function replacement(p: Plan, percent: number) {
  if (
    !p.gasCeiling ||
    percent > (p.maxBump ?? 0) ||
    !tiers.some((n) => n === percent)
  )
    throw Error('No approved escalation tier.');
  const raised = bump(p, percent);
  if (parseGwei(raised.fee) > parseGwei(p.gasCeiling))
    throw Error('Replacement exceeds the original gas ceiling.');
  return raised;
}
export function recommend(p: Plan, market: Market, cap: string) {
  const base = parseGwei(market.base),
    target = market.fill < 50 ? 0n : parseGwei(market.tip);
  for (const tier of tiers) {
    const plan = replacement(p, tier);
    checkCost(plan, cap);
    const tip = parseGwei(plan.tip);
    if (tip >= target && parseGwei(plan.fee) >= base + tip)
      return { plan, tier };
  }
  throw Error(
    'No allowed speed-up covers current competition. Keep watching the original hash.',
  );
}

// Keep legacy claim timestamps out of first-send statistics.
export function phaseSevenSummary(history: import('./agent').Activity[]) {
  const recent = history.filter(
    (j) =>
      j.plan.gasCeiling &&
      !['armed', 'broadcasting', 'pending', 'cancelled'].includes(j.status),
  );
  const times = recent
    .flatMap((j) =>
      j.releasedAt ? [Date.parse(j.releasedAt) - j.plan.starts * 1000] : [],
    )
    .sort((a, b) => a - b);
  const n = times.length;
  return {
    count: recent.length,
    confirmed: recent.filter((j) => j.status === 'minted').length,
    replacements: recent.filter((j) => j.priorHash).length,
    samples: n,
    median: n
      ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
      : null,
    p95: n ? times[Math.ceil(0.95 * n) - 1] : null,
  };
}
