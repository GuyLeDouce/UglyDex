'use client';
import { useState } from 'react';
import { race } from '@/domain/beast';
import s from './wallet.module.css';
export function RaceLab({
  median,
  tail,
}: {
  median: number | null;
  tail: number | null;
}) {
  const [delay, setDelay] = useState<number | null>(null);
  const [rivals, setRivals] = useState(100);
  const [supply, setSupply] = useState(10);
  const [spread, setSpread] = useState(1000);
  const ms = delay ?? median ?? 100;
  const result = race(ms, rivals, supply, spread);
  return (
    <details className={s.order}>
      <summary>BEAST MODE　/　Race simulator</summary>
      <p>
        100 local races · One token per wallet. Rivals arrive uniformly over the
        selected interval. Ties favour rivals. This excludes network and block
        ordering effects. No signatures or transactions.
      </p>
      <label>
        Release delay · {ms} ms
        <input
          type="range"
          min={0}
          max={Math.max(3000, ms)}
          value={ms}
          onChange={(e) => setDelay(Number(e.target.value))}
        />
      </label>
      <button
        type="button"
        className={s.secondary}
        disabled={median == null}
        onClick={() => setDelay(null)}
      >
        Use median
      </button>{' '}
      <button
        type="button"
        className={s.secondary}
        disabled={tail == null}
        onClick={() => setDelay(tail)}
      >
        Use P95
      </button>
      <label>
        Competing wallets · {rivals}
        <input
          type="range"
          min={1}
          max={500}
          value={rivals}
          onChange={(e) => setRivals(Number(e.target.value))}
        />
      </label>
      <label>
        Available NFTs · {supply}
        <input
          type="range"
          min={1}
          max={100}
          value={supply}
          onChange={(e) => setSupply(Number(e.target.value))}
        />
      </label>
      <label>
        Arrival interval · {spread} ms
        <input
          type="range"
          min={100}
          max={5000}
          step={100}
          value={spread}
          onChange={(e) => setSpread(Number(e.target.value))}
        />
      </label>
      <p aria-live="polite">
        <strong>{result.wins} / 100 simulated wins</strong> · Average position{' '}
        {result.rank.toFixed(1)}
      </p>
    </details>
  );
}
