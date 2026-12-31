export const settling = 'Wait for the current submission to settle.';

// The caller retains one immutable signature in memory. Never retry an
// ambiguous network failure or a changed order. The server rechecks every try.
export async function reserveSigned(
  submit: () => Promise<unknown>,
  starts: number,
  active: () => boolean,
  notify: () => void,
) {
  const deadline = Math.min(Date.now() + 90000, starts * 1000 - 5000);
  for (let attempt = 0; ; attempt++) {
    if (!active()) throw Error('Reservation stopped. Check Activity.');
    try {
      await submit();
      return;
    } catch (e) {
      if (!(e instanceof Error) || e.message !== settling) throw e;
      if (attempt >= 18 || Date.now() + 5000 >= deadline)
        throw Error(
          'Still settling. This order was not armed. Check Activity before signing again.',
        );
      notify();
      await new Promise((resolve) => setTimeout(resolve, 5000));
      if (Date.now() >= deadline)
        throw Error(
          'Reservation timed out. Check Activity before signing again.',
        );
    }
  }
}

export function latencyCause(
  start: number,
  checks: Record<string, number>,
  claim: number,
  relay: number,
) {
  const stages = [
    ['Worker wake', start],
    ['Database claim', claim],
    ['Relay readiness', relay],
    ...Object.entries(checks),
  ] as [string, number][];
  return stages.sort((a, b) => b[1] - a[1])[0][0];
}
