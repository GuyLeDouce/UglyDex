'use client';

import { ArcadeCreditReading } from './arcade-runtime';

import { useEffect, useRef, useState } from 'react';
import {
  type MawExchangeDirection,
  type MawExchangeView,
  mawExchangeAmount,
} from '@/domain/arcade-maw-exchange';

const path = '/api/arcade/maw/charm/exchange';
const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });
const netFormat = new Intl.NumberFormat('en-CA', {
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
const activityDate = new Intl.DateTimeFormat('en-CA', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/Toronto',
  timeZoneName: 'short',
});

function formatCharm(balance: string) {
  const [whole, fraction] = balance.split('.');
  const decimal = fraction?.replace(/0+$/, '');
  return (
    format.format(BigInt(whole)) + (decimal ? '.' + decimal : '') + ' $CHARM'
  );
}

async function readWallet(
  signal?: AbortSignal,
  balance = false,
): Promise<MawExchangeView> {
  const response = await fetch(path + (balance ? '?balance=1' : ''), {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(
      result?.error ?? 'The Arcade wallet is temporarily unavailable.',
    );
  }
  return response.json();
}

export function ArcadeMawExchange({
  initial,
  withdrawOnly = false,
}: {
  initial: MawExchangeView;
  withdrawOnly?: boolean;
}) {
  const [view, setView] = useState(initial);
  const [direction, setDirection] = useState<MawExchangeDirection>(
    withdrawOnly ? 'SELL' : 'BUY',
  );
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState<number | null>(null);
  const [charmBalance, setCharmBalance] = useState<string | null>(null);
  const [checkingBalance, setCheckingBalance] = useState(false);
  const submission = useRef<{
    direction: MawExchangeDirection;
    amount: number;
    id: string;
  } | null>(null);
  const clickLocked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [unverified, setUnverified] = useState(false);
  const pending = view.pending;
  const active = !!pending && pending.status !== 'REVIEW';
  const treasurySettling = !pending && view.treasuryStatus === 'settling';

  useEffect(() => {
    if (!active && !unverified && !treasurySettling) return;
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
  }, [active, unverified, treasurySettling]);

  useEffect(() => {
    if (active || unverified || busy) return;
    let controller: AbortController | undefined;
    function refresh() {
      if (document.visibilityState !== 'visible') return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void readWallet(request.signal)
        .then((updated) => {
          if (!request.signal.aborted) setView(updated);
        })
        .catch(() => {
          /* Keep the most recent confirmed wallet view. */
        });
    }
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller?.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, busy, unverified]);

  async function checkBalance() {
    setCheckingBalance(true);
    setNotice('');
    setCharmBalance(null);
    try {
      const updated = await readWallet(undefined, true);
      setView(updated);
      setCharmBalance(updated.charmBalance ?? null);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Could not check your DRIP balance.',
      );
    } finally {
      setCheckingBalance(false);
    }
  }

  async function exchange(amount: number) {
    if (clickLocked.current) return;
    clickLocked.current = true;
    setBusy(true);
    setNotice('');
    setReview(null);
    setCharmBalance(null);
    const prior = submission.current;
    const request =
      prior?.direction === direction && prior.amount === amount
        ? prior
        : { id: crypto.randomUUID(), direction, amount };
    submission.current = request;
    try {
      const response = await fetch(path, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', ...request }),
      });
      const result = await response.json();
      if (response.ok) {
        submission.current = null;
        setAmount('');
      } else {
        if (response.status < 500) submission.current = null;
        setNotice(result?.error ?? 'Could not start the exchange.');
      }
    } catch {
      setNotice(
        'The cashier couldn’t confirm that your request arrived. Check your wallet before trying again.',
      );
    } finally {
      try {
        setView(await readWallet());
      } catch {
        setUnverified(true);
      }
      setBusy(false);
      clickLocked.current = false;
    }
  }

  async function refreshStatus() {
    setNotice('');
    setUnverified(true);
    try {
      setView(await readWallet());
      setUnverified(false);
    } catch {
      setNotice('The cashier couldn’t refresh its status. Checking again…');
    }
  }

  const parsed = mawExchangeAmount.safeParse(Number(amount));
  const buying = direction === 'BUY';
  const maxAmount = buying
    ? charmBalance === null
      ? null
      : Math.min(99_999_999, Number(charmBalance.split('.')[0]))
    : Math.min(99_999_999, Math.floor(view.balanceUnits / 100));
  const enough =
    parsed.success && maxAmount !== null && parsed.data <= maxAmount;
  const latest = view.latest;
  const ready =
    view.available &&
    view.treasuryStatus === 'ready' &&
    !pending &&
    !unverified;
  const wholeCredits = format.format(Math.floor(view.balanceUnits / 100));
  const source = buying ? '$CHARM' : 'Real Credits';
  const destination = buying ? 'Real Credits' : '$CHARM';
  return (
    <>
      <ArcadeCreditReading mode="real" balance={view.balanceUnits / 100} />
      <section
        id="charm-credits"
        className="panel"
        aria-labelledby="charm-exchange-title"
      >
        <h2 id="charm-exchange-title">Real Credits</h2>
        <div className="arcade-cashier-balances">
          <p>
            <span>Arcade balance</span>
            <b>{format.format(view.balanceUnits / 100)} credits</b>
          </p>
          {!withdrawOnly && (
            <p>
              <span>DRIP balance</span>
              <b>
                {charmBalance === null
                  ? 'Check in Buy credits'
                  : formatCharm(charmBalance)}
              </b>
            </p>
          )}
        </div>
        <p>
          1 $CHARM = 1 Real Credit. You can exchange whole amounts. Any fraction
          stays in its current balance.
        </p>
        {!withdrawOnly && (
          <div className="arcade-controls" aria-label="Exchange direction">
            {(['BUY', 'SELL'] as const).map((value) => (
              <button
                type="button"
                className="button"
                key={value}
                aria-pressed={direction === value}
                disabled={busy || review !== null}
                onClick={() => {
                  setDirection(value);
                  setAmount('');
                  setNotice('');
                }}
              >
                {value === 'BUY' ? 'Buy credits' : 'Cash out'}
              </button>
            ))}
          </div>
        )}
        {ready && !busy && review === null && (
          <div className="arcade-cashier-form">
            {buying ? (
              <div className="arcade-controls">
                <button
                  type="button"
                  className="button"
                  onClick={() => void checkBalance()}
                  disabled={checkingBalance}
                >
                  {checkingBalance
                    ? 'Checking DRIP…'
                    : charmBalance === null
                      ? 'Check $CHARM balance'
                      : 'Refresh $CHARM balance'}
                </button>
              </div>
            ) : (
              <p>
                You can cash out {wholeCredits} whole credits to your linked
                DRIP account.
              </p>
            )}
            {(!buying || charmBalance !== null) && (
              <>
                <label>
                  Amount in {source}
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    max={maxAmount || undefined}
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      setNotice('');
                    }}
                  />
                </label>
                {parsed.success && maxAmount !== null && !enough && (
                  <p role="status">
                    Your {source} balance covers up to{' '}
                    {format.format(maxAmount)}.
                  </p>
                )}
                <button
                  type="button"
                  className="button"
                  disabled={!enough || checkingBalance}
                  onClick={() => {
                    if (parsed.success && enough) {
                      setNotice('');
                      setReview(parsed.data);
                    }
                  }}
                >
                  Review exchange
                </button>
              </>
            )}
          </div>
        )}
        {review !== null && ready && (
          <div className="arcade-cashier-review">
            <h3>Confirm exchange</h3>
            <p>
              Send {format.format(review)} {source} and receive{' '}
              {format.format(review)} {destination}.
            </p>
            <div className="arcade-controls">
              <button
                type="button"
                className="button"
                onClick={() => void exchange(review)}
              >
                {buying ? 'Confirm purchase' : 'Confirm cash out'}
              </button>
              <button
                type="button"
                className="button"
                onClick={() => setReview(null)}
              >
                Back
              </button>
            </div>
          </div>
        )}
        {(busy || unverified || active) && (
          <p role="status">
            Checking your exchange with DRIP. You can leave this page and check
            back here.
          </p>
        )}
        {pending?.status === 'REVIEW' && (
          <>
            <p role="status">
              Your exchange needs treasury review. Please don’t submit it again.
              Reference {pending.id}.
            </p>
            <button
              type="button"
              className="button"
              disabled={unverified}
              onClick={() => void refreshStatus()}
            >
              Check exchange status
            </button>
          </>
        )}
        {!pending && view.available && view.treasuryStatus !== 'ready' && (
          <>
            <p role="status">
              {treasurySettling
                ? 'The cashier is finishing another player’s exchange. We’ll check again automatically.'
                : 'The cashier is paused while Ugly Labs reviews an exchange.'}{' '}
              You haven’t been charged for a new exchange.
            </p>
            <button
              type="button"
              className="button"
              disabled={unverified}
              onClick={() => void refreshStatus()}
            >
              Check cashier status
            </button>
          </>
        )}
        {!view.available && !pending && (
          <p>CHARM exchange is currently paused.</p>
        )}
        {notice && !pending && view.treasuryStatus === 'ready' && (
          <p role="status">{notice}</p>
        )}
        {latest && !pending && !busy && (
          <p className="arcade-cashier-previous">
            Previous exchange{' '}
            {latest.status === 'REJECTED'
              ? 'was declined'
              : latest.direction === 'BUY'
                ? `bought ${format.format(latest.amount)} credits`
                : `cashed out ${format.format(latest.amount)} credits`}
            .
          </p>
        )}
      </section>
      <section
        className="panel arcade-real-activity-panel"
        id="credit-activity"
        aria-labelledby="real-activity-title"
      >
        <h2 id="real-activity-title">Recent Real Credits activity</h2>
        {!view.activity?.length ? (
          <p>No Real Credits activity yet.</p>
        ) : (
          <div
            className="arcade-history arcade-real-activity"
            tabIndex={0}
            role="region"
            aria-labelledby="real-activity-title"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Activity</th>
                  <th scope="col">Spent</th>
                  <th scope="col">Received</th>
                  <th scope="col">Net</th>
                  <th scope="col">Started</th>
                </tr>
              </thead>
              <tbody>
                {view.activity.map((entry) => {
                  const net = entry.creditUnits - entry.debitUnits;
                  return (
                    <tr key={entry.id}>
                      <th scope="row">
                        {entry.action}
                        {entry.inProgress && <small>In progress</small>}
                      </th>
                      <td>
                        {entry.debitUnits
                          ? format.format(entry.debitUnits / 100)
                          : '—'}
                      </td>
                      <td>
                        {entry.inProgress || !entry.creditUnits
                          ? '—'
                          : format.format(entry.creditUnits / 100)}
                      </td>
                      <td>{netFormat.format(net / 100)}</td>
                      <td>
                        <time dateTime={entry.startedAt}>
                          {activityDate.format(new Date(entry.startedAt))}
                        </time>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
