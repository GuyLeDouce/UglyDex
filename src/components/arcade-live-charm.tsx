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
  alignment_required: 'The existing DRIP economy alignment check must complete.',
  economy_mismatch: 'The configured CHARM economy differs from verified DRIP evidence. No balance was displayed.',
  identity_conflict: 'Conflicting DRIP identity evidence requires review.',
  identity_unresolved: 'No verified DRIP account could be resolved.',
  credentials_read_required: 'The read credential cannot inspect Discord links.',
  balance_unavailable: 'DRIP returned no balance for the configured CHARM currency.',
  rate_limited: 'The shared DRIP request budget is busy. Try again later.',
  drip_access_denied: 'DRIP denied the read request. Check its API permissions.',
  unavailable: 'The live DRIP read is unavailable.',
};

export function ArcadeLiveCharm() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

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
    <section className="panel" aria-label="Live CHARM check">
      <h2>Actual CHARM balance</h2>
      <p className="arcade-muted">
        Owner-only connection test using the real DRIP account. This is a
        read-only observation, separate from practice scores.
      </p>
      <button
        className="button"
        type="button"
        disabled={busy}
        onClick={check}
      >
        {busy ? 'Checking DRIP…' : 'Check actual CHARM'}
      </button>
      <div aria-live="polite">
        {result?.available === true ? (
          <>
            <p className="arcade-hud">{result.balance} CHARM</p>
            <p className="arcade-muted">Verified by DRIP at {result.observedAt}</p>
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
