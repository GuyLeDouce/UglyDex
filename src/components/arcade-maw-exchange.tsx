'use client';

import { useEffect, useState } from 'react';
import {
  type MawExchangeDirection,
  type MawExchangeView,
  mawExchangeAmount,
} from '@/domain/arcade-maw-exchange';

const path = '/api/arcade/maw/charm/exchange';
const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });

async function readWallet(signal?: AbortSignal): Promise<MawExchangeView> {
  const response = await fetch(path, { cache: 'no-store', signal });
  if (!response.ok)
    throw new Error('The Arcade wallet is temporarily unavailable.');
  return response.json();
}

export function ArcadeMawExchange({ initial }: { initial: MawExchangeView }) {
  const [view, setView] = useState(initial);
  const [amount, setAmount] = useState('1');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [unverified, setUnverified] = useState(false);
  const pending = view.pending;
  const active = !!pending && pending.status !== 'REVIEW';

  useEffect(() => {
    if (!active && !unverified) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const updated = await readWallet(controller.signal);
        if (!controller.signal.aborted) {
          setView(updated);
          setUnverified(false);
        }
      } catch {
        // Keep checking the operation already submitted.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(check, 3500);
      }
    }
    timer = setTimeout(check, 3500);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active, unverified]);

  async function exchange(direction: MawExchangeDirection, amount: number) {
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(path, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start',
          id: crypto.randomUUID(),
          direction,
          amount,
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result?.error ?? 'Could not start the exchange.');
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Could not start the exchange.',
      );
    } finally {
      try {
        setView(await readWallet());
      } catch {
        setUnverified(true);
      }
      setBusy(false);
    }
  }

  const parsed = mawExchangeAmount.safeParse(Number(amount));
  const latest = view.latest;
  const allowExchange = view.available && !pending && !unverified;

  return (
    <section
      id="charm-credits"
      className="panel"
      aria-labelledby="charm-exchange-title"
    >
      <h2 id="charm-exchange-title">CHARM-backed Arcade credits</h2>
      <p>
        <strong>{format.format(view.balanceUnits / 100)}</strong> credits
        available
      </p>
      <p>
        Buy and sell whole credits at 1 credit per CHARM. Any fraction stays in
        your wallet.
      </p>
      {allowExchange && (
        <>
          <label>
            Amount in CHARM
            <input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              max="99999999"
              value={amount}
              disabled={busy}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
          <div className="arcade-controls">
            <button
              type="button"
              className="button"
              disabled={busy || !parsed.success}
              onClick={() =>
                parsed.success && void exchange('BUY', parsed.data)
              }
            >
              Buy Credits
            </button>
            <button
              type="button"
              className="button"
              disabled={
                busy || !parsed.success || parsed.data * 100 > view.balanceUnits
              }
              onClick={() =>
                parsed.success && void exchange('SELL', parsed.data)
              }
            >
              Sell Credits
            </button>
          </div>
        </>
      )}
      {(busy || unverified || active) && (
        <p role="status">
          Checking your DRIP balances and verifying the exchange…
        </p>
      )}
      {pending?.status === 'REVIEW' && (
        <p role="status">
          DRIP balances did not confirm the exchange. It is on hold for treasury
          review.
        </p>
      )}
      {!view.available && !pending && (
        <p>CHARM exchange is currently paused.</p>
      )}
      {notice && !pending && <p role="status">{notice}</p>}
      {latest && !pending && !busy && (
        <p role="status">
          Last exchange{' '}
          {latest.status === 'REJECTED'
            ? 'was declined'
            : latest.direction === 'BUY'
              ? `bought ${format.format(latest.amount)} credits`
              : `sold ${format.format(latest.amount)} credits`}
          .
        </p>
      )}
    </section>
  );
}
