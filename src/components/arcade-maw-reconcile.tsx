'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function ArcadeMawReconcile() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reconcile() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/arcade/maw/charm/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: 'APPLY 10 CHARM' }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error ?? 'Deposit verification is unavailable.',
        );
      }
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Deposit verification is unavailable.',
      );
      setBusy(false);
    }
  }

  return (
    <section className="arcade-controls" aria-label="CHARM pilot deposit">
      <p>
        Reconcile your existing deposit for 10 CHARM credits. DRIP must verify
        the separate payout reserve before you can play. Cash-out is currently
        unavailable.
      </p>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={reconcile}
      >
        {busy ? 'Verifying deposit…' : 'Apply existing 10 CHARM'}
      </button>
      {error && <p role="status">{error}</p>}
    </section>
  );
}
