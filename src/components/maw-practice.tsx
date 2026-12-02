'use client';
import Image from 'next/image';
import { useState } from 'react';
const art = ['210', '212', '2748', '328', '1497', 'wild', 'scatter'];
const bets = [5, 10, 25, 50, 100, 250, 500, 1000];
type Packet = {
  bet: number;
  result: {
    finalGrid?: number[][];
    initialGrid?: number[][];
    totalWin: number;
  };
  state: Record<string, unknown>;
};
export function MawPractice({ available }: { available: boolean }) {
  const [bet, setBet] = useState(25);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const free = Number(packet?.state?.free ?? 0);
  async function spin() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/arcade/maw/practice/spin', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bet: free ? Number(packet?.state?.bet ?? bet) : bet,
          portalOnly: free > 0,
          state: packet?.state,
        }),
      });
      if (!res.ok) throw new Error();
      const next = (await res.json()) as Packet;
      setPacket(next);
      setTotal((t) => t + (next.result?.totalWin ?? 0));
    } catch {
      setError('Practice is unavailable right now.');
    } finally {
      setBusy(false);
    }
  }
  const grid = packet?.result?.initialGrid;
  return (
    <section className="panel">
      {!available && (
        <p role="status">The Arcade service is not configured. Spin is off.</p>
      )}
      <div
        className="arcade-reels"
        role="img"
        aria-label="Reels from the last practice spin"
      >
        {Array.from({ length: 15 }, (_, i) => {
          const sym = grid?.[i % 5]?.[Math.floor(i / 5)];
          return typeof sym === 'number' && art[sym] ? (
            <Image
              unoptimized
              key={i}
              src={`/arcade/${art[sym]}.webp`}
              alt=""
              width={120}
              height={120}
            />
          ) : (
            <span key={i} />
          );
        })}
      </div>
      <div className="arcade-controls">
        <label>
          Practice bet{' '}
          <select
            value={bet}
            disabled={free > 0 || busy}
            onChange={(e) => setBet(Number(e.target.value))}
          >
            {bets.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        <button
          className="button primary"
          disabled={busy || !available}
          onClick={spin}
        >
          {free > 0 ? `Free spin (${free} left)` : 'Spin'}
        </button>
      </div>
      <p aria-live="polite">
        Last: {packet?.result?.totalWin ?? 0} practice points · Session total:{' '}
        {total} practice points
      </p>
      {error && <p role="alert">{error}</p>}
      <p className="arcade-muted">
        Practice points are not CHARM and cannot be redeemed.
      </p>
    </section>
  );
}
