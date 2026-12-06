'use client';

import { useEffect, useState } from 'react';
import {
  type MawExchangeCommand,
  type MawExchangeReceipt,
  type MawExchangeView,
  mawExchangeAmount,
} from '@/domain/arcade-maw-exchange';

const path = '/api/arcade/maw/charm/exchange';
const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });

type ExchangeResult = { operation: MawExchangeReceipt; retryAt?: string };

export function ArcadeMawExchange({ initial }: { initial: MawExchangeView }) {
  const [view, setView] = useState(initial);
  const [amount, setAmount] = useState('1');
  const [quote, setQuote] = useState<ExchangeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const [transactionId, setTransactionId] = useState('');
  const [unverified, setUnverified] = useState(false);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  async function refresh() {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok)
      throw new Error(
        'Could not verify the saved Arcade wallet. Reload before exchanging again.',
      );
    setView(await response.json());
    setUnverified(false);
  }

  async function act(command?: MawExchangeCommand) {
    setBusy(true);
    setNotice('');
    try {
      if (!command) {
        await refresh();
        return;
      }
      const response = await fetch(path, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result?.error ?? 'Could not verify the exchange.');
      const exchange = result as ExchangeResult;
      if (exchange.operation.status === 'QUOTED') {
        setQuote(exchange);
        return;
      }
      setQuote(null);
      setReviewed(false);
      setTransactionId('');
      await refresh();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Could not verify the exchange.',
      );
      if (command?.action === 'confirm' || command?.action === 'reconcile') {
        setQuote(null);
        setUnverified(true);
        await refresh().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  const parsed = mawExchangeAmount.safeParse(Number(amount));
  const latest = view.latest;
  const pending = view.pending;
  const wait =
    Math.max(0, Math.ceil((Date.parse(quote?.retryAt ?? '') - now) / 1000)) ||
    0;
  const expired = !!quote && now >= Date.parse(quote.operation.expiresAt);
  const settleReady =
    !!pending?.reviewAt && now >= Date.parse(pending.reviewAt);
  const allowExchange = view.available && !view.pending && !unverified;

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
        Buy and sell at 1 credit per CHARM. Exchanges use whole credits. Any
        fractional balance stays in your wallet.
      </p>
      {allowExchange && !quote && (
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
                parsed.success &&
                void act({
                  action: 'quote',
                  direction: 'BUY',
                  amount: parsed.data,
                })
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
                parsed.success &&
                void act({
                  action: 'quote',
                  direction: 'SELL',
                  amount: parsed.data,
                })
              }
            >
              Sell Credits
            </button>
          </div>
        </>
      )}
      {allowExchange && quote && (
        <div className="arcade-controls">
          <p>
            {quote.operation.direction === 'BUY'
              ? `Spend ${format.format(quote.operation.amount)} CHARM from your linked DRIP account for the same number of credits.`
              : `Sell ${format.format(quote.operation.amount)} credits to receive the same amount of CHARM in your linked DRIP account.`}
          </p>
          <button
            type="button"
            className="button"
            disabled={busy || wait > 0 || expired}
            onClick={() =>
              void act({ action: 'confirm', id: quote.operation.id })
            }
          >
            {expired
              ? 'Quote expired'
              : wait > 0
                ? `Confirm in ${wait}s`
                : quote.operation.direction === 'BUY'
                  ? 'Confirm purchase'
                  : 'Confirm sale'}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setQuote(null)}
          >
            {expired ? 'Request a new quote' : 'Cancel quote'}
          </button>
        </div>
      )}
      {pending && (
        <>
          <p role="status">
            Exchange pending verification. Spins and additional exchanges are
            paused.
          </p>
          {settleReady && (
            <div className="arcade-controls">
              <label>
                DRIP dashboard transaction ID
                <input
                  value={transactionId}
                  onChange={(event) => setTransactionId(event.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                I verified the accounts, direction and {pending.amount} CHARM
                amount in DRIP.
              </label>
              <button
                type="button"
                className="button"
                disabled={
                  busy || !reviewed || !/^[a-f0-9]{24}$/i.test(transactionId)
                }
                onClick={() =>
                  void act({
                    action: 'reconcile',
                    id: pending.id,
                    transactionId,
                    reviewed: true,
                  })
                }
              >
                Reconcile exchange
              </button>
            </div>
          )}
        </>
      )}
      {!view.available && !pending && (
        <p>CHARM exchange is currently paused.</p>
      )}
      {(pending || unverified) && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void act()}
        >
          Refresh exchange status
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {latest && !pending && (
        <p>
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
