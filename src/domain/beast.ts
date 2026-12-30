import { formatGwei, parseGwei } from 'viem';

export function outlook(samples: bigint[], tip: bigint) {
  if (samples.length < 2) return;
  const ordered = [...samples].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const current = samples[samples.length - 1],
    median = ordered[Math.floor(samples.length / 2)],
    peak = ordered[ordered.length - 1];
  const volatile = peak * 2n > median * 3n;
  const target =
    (current > peak / 2n ? current * 2n : peak) * (volatile ? 2n : 1n) + tip;
  return {
    blocks: samples.length,
    peak: formatGwei(peak),
    volatile,
    ceiling: formatGwei(target),
    overLimit: target > parseGwei('10'),
  };
}

export function advice(message: string) {
  if (/gas|fee/i.test(message))
    return 'Check live fees. To raise a cap, cancel an unsent order and sign a new quote.';
  if (/supply/i.test(message))
    return 'Check remaining supply before the window closes. Quantity changes require a new signature.';
  return 'Check Mission Control and the transaction hash before retrying. Avoid duplicate orders.';
}

// Local deterministic FCFS model. Each competing wallet requests one token.
// Tie breaks go to rivals. No keys, real orders, timers or network calls.
export function race(
  delay: number,
  rivals: number,
  supply: number,
  spread: number,
) {
  let seed = 612,
    wins = 0,
    totalRank = 0;
  for (let round = 0; round < 100; round++) {
    let rank = 1;
    for (let i = 0; i < rivals; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      if ((seed / 4294967296) * spread <= delay) rank++;
    }
    if (rank <= supply) wins++;
    totalRank += rank;
  }
  return { wins, rank: totalRank / 100 };
}
