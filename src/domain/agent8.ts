import type { Activity } from './agent';
export function raceStats(
  position: number,
  own: string,
  wallet: string,
  logs: {
    transactionHash: string;
    transactionIndex: number;
    recipient: string;
  }[],
) {
  const others = new Set<string>(),
    ahead = new Set<string>();
  let earlierTokens = 0;
  for (const l of logs) {
    if (
      l.transactionHash === own ||
      l.recipient.toLowerCase() === wallet.toLowerCase()
    )
      continue;
    others.add(l.transactionHash);
    if (l.transactionIndex < position) {
      ahead.add(l.transactionHash);
      earlierTokens++;
    }
  }
  return {
    position: position + 1,
    others: others.size,
    ahead: ahead.size,
    earlierTokens,
  };
}
export function outcome(
  j: Pick<Activity, 'status' | 'note' | 'attempts' | 'timing' | 'plan'>,
) {
  const t = j.timing;
  if (j.status === 'minted')
    return (t?.requested ?? 0) > j.plan.quantity
      ? 'Fallback minted'
      : 'Mint successful';
  if (
    j.status === 'blocked' &&
    !j.attempts &&
    /supply|sold out|wallet limit|eligibility/i.test(j.note)
  )
    return 'Protected skip';
  if (j.status === 'reverted') {
    const lost =
      t?.remaining !== undefined &&
      t.remaining >= j.plan.quantity &&
      t.remaining - (t.race?.earlierTokens ?? 0) < j.plan.quantity;
    return lost
      ? 'Likely lost race · revert cause unconfirmed'
      : 'Contract reverted · cause unconfirmed';
  }
  return null;
}
