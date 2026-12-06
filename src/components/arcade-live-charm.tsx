'use client';

import { useRef, useState } from 'react';

type Result =
  | {
      available: true;
      balance: string;
      observedAt: string;
      economyAlignment: 'verified' | 'pending';
    }
  | { available: false; reason: string };

const messages: Record<string, string> = {
  consent_required: 'Enable Discord tracking consent and sign in as the owner.',
  alignment_required:
    'The existing DRIP economy alignment check must complete.',
  economy_mismatch:
    'The configured CHARM economy differs from verified DRIP evidence. No balance was displayed.',
  identity_conflict: 'Conflicting DRIP identity evidence requires review.',
  identity_unresolved: 'No verified DRIP account could be resolved.',
  credentials_read_required:
    'The read credential cannot inspect Discord links.',
  balance_unavailable:
    'DRIP returned no balance for the configured CHARM currency.',
  rate_limited: 'The shared DRIP request budget is busy. Try again later.',
  drip_access_denied:
    'DRIP denied the read request. Check its API permissions.',
  unavailable: 'The live DRIP read is unavailable.',
};

export function ArcadeLiveCharm({
  initial,
}: {
  initial?:
    | { available: true; balance: string; observedAt: string }
    | { available: false };
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const visible = result?.available
    ? result
    : result &&
        [
          'consent_required',
          'identity_conflict',
          'economy_mismatch',
          'identity_unresolved',
        ].includes(result.reason)
      ? null
      : initial?.available
        ? initial
        : null;

  async function check() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/arcade/wallet/live', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = (await response.json()) as Result;
      if (
        response.ok &&
        data.available === true &&
        typeof data.balance === 'string' &&
        typeof data.observedAt === 'string'
      )
        setResult(data);
      else
        setResult({
          available: false,
          reason: !data.available ? data.reason : 'unavailable',
        });
    } catch {
      setResult({ available: false, reason: 'unavailable' });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="DRIP CHARM balance">
      <h2>$CHARM</h2>
      {visible ? (
        <p className="arcade-wallet-balance">
          {visible.balance.replace(/^\d+/, (digits) =>
            digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','),
          )}{' '}
          CHARM
        </p>
      ) : (
        <p role="status">No current verified balance.</p>
      )}
      {visible && (
        <p className="arcade-muted">
          Observed{' '}
          {new Date(visible.observedAt).toLocaleString('en-US', {
            timeZone: 'America/Toronto',
            timeZoneName: 'short',
          })}
        </p>
      )}
      <p className="arcade-muted">
        Read-only DRIP balance. Never used for practice credits.
      </p>
      <button className="button" type="button" disabled={busy} onClick={check}>
        {busy ? 'Checking DRIP…' : 'Refresh CHARM balance'}
      </button>
      <div aria-live="polite">
        {result?.available === true ? (
          <>
            <p className="arcade-muted">Verified by DRIP.</p>
            {result.economyAlignment === 'pending' && (
              <p role="status">
                Direct read of the configured currency only. Cross-service
                economy alignment is pending; the synchronization worker and
                exchange remain blocked.
              </p>
            )}
          </>
        ) : result ? (
          <p>{messages[result.reason] ?? messages.unavailable}</p>
        ) : null}
      </div>
    </section>
  );
}
