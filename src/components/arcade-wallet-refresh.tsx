'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

export function ArcadeWalletRefresh() {
  const router = useRouter();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function requestRefresh() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/arcade/wallet/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (response.status === 202) {
        setMessage(
          'Balance refresh requested. Check again after the existing DRIP sync processes it.',
        );
        router.refresh();
      } else if (response.status === 409 || response.status === 429) {
        setMessage(
          'Refresh is limited or requires Discord tracking consent in UglyDex.',
        );
      } else {
        setMessage('DRIP balance refresh is currently unavailable.');
      }
    } catch {
      setMessage('Could not request a refresh. Try again later.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="arcade-controls">
        <button
          className="button"
          onClick={requestRefresh}
          disabled={busy}
          type="button"
        >
          {busy ? 'Requesting…' : 'Request balance refresh'}
        </button>
        <button
          className="button"
          onClick={() => router.refresh()}
          type="button"
        >
          Check balance
        </button>
      </div>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <p className="arcade-muted">
        The existing DRIP sync reads your verified balance. No CHARM is moved.
      </p>
    </div>
  );
}
