'use client';

import { useRef, useState } from 'react';
type View = {
  enabled: boolean;
  state: { balance: number; revision: number; free: number };
  statistics?: {
    spins: number;
    purchases: number;
    spent: number;
    won: number;
    best: {
      rank: number;
      revision: number;
      award: number;
      createdAt: string;
    }[];
  };
  entries: {
    revision: number;
    kind: string;
    stake: number;
    award: number;
    balance: number;
    createdAt: string;
  }[];
};
const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 3 });

export function ArcadePracticeWallet({ initial }: { initial: View | null }) {
  const [view, setView] = useState(initial);
  const [amount, setAmount] = useState('1000');
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const path = '/api/arcade/practice/wallet';

  async function refresh() {
    const response = await fetch(path, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) throw Error('Practice wallet unavailable.');
    const next = (await response.json()) as View;
    setView(next);
  }

  async function fund() {
    if (lock.current || !view?.enabled || !confirmed) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'FUND',
          revision: view.state.revision,
          amount: Number(amount),
          confirm: 'PRACTICE_ONLY',
        }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Funding unavailable.');
      setConfirmed(false);
      await refresh();
      setMessage('Practice credits added. No CHARM was moved.');
    } catch (error) {
      setConfirmed(false);
      try {
        await refresh();
      } catch {
        /* Preserve the last displayed observation. */
      }
      setMessage(
        error instanceof Error
          ? error.message
          : 'Could not confirm the result. Refresh before retrying.',
      );
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  const validAmount =
    /^\d+$/.test(amount) && Number(amount) >= 1 && Number(amount) <= 10000;
  return (
    <>
      <section className="panel">
        <h2>Maw practice credits</h2>
        {view ? (
          <p className="arcade-wallet-balance">{fmt(view.state.balance)}</p>
        ) : (
          <p>Practice wallet unavailable.</p>
        )}
        <p className="arcade-muted">
          Separate, persistent test credits. Never exchangeable for CHARM, NFTs
          or prizes. Zero initial balance; no automatic grants, resets or
          expiry.
        </p>
        {view?.enabled ? (
          <>
            <label htmlFor="practice-fund">
              Explicit test funding (1–10,000 credits)
            </label>
            <div className="arcade-controls">
              <input
                id="practice-fund"
                type="number"
                min={1}
                max={10000}
                step={1}
                value={amount}
                disabled={busy}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setConfirmed(false);
                }}
              />
              <button
                type="button"
                className="button"
                onClick={fund}
                disabled={busy || !confirmed || !validAmount}
              >
                Add test credits
              </button>
            </div>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{' '}
              I understand these credits have no value.
            </label>
          </>
        ) : (
          <p>Persistent practice is disabled by the owner control.</p>
        )}
        <p role="status">{message}</p>
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={() => {
            if (lock.current) return;
            lock.current = true;
            setBusy(true);
            void refresh()
              .catch(() => setMessage('Practice wallet unavailable.'))
              .finally(() => {
                lock.current = false;
                setBusy(false);
              });
          }}
        >
          Refresh practice wallet
        </button>
      </section>
      {view?.statistics && (
        <section className="panel">
          <h2>Personal practice records</h2>
          <p>Only your non-redeemable practice activity is included.</p>
          <div className="arcade-stat-grid">
            {[
              ['Spins', view.statistics.spins],
              ['Bonus purchases', view.statistics.purchases],
              ['Credits used', view.statistics.spent],
              ['Credits won', view.statistics.won],
            ].map(([label, amount]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{fmt(Number(amount))}</strong>
              </div>
            ))}
          </div>
          <h3>Top 10 personal wins</h3>
          {view.statistics.best.length ? (
            <div className="arcade-history">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Win</th>
                    <th>Spin record</th>
                  </tr>
                </thead>
                <tbody>
                  {view.statistics.best.map((entry) => (
                    <tr key={entry.revision}>
                      <td>{entry.rank}</td>
                      <td>{fmt(entry.award)}</td>
                      <td>#{entry.revision}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No recorded practice wins yet.</p>
          )}
        </section>
      )}
      <section className="panel">
        <h2>Recent practice activity</h2>
        {!view?.entries.length ? (
          <p>No practice transactions yet.</p>
        ) : (
          <div className="arcade-history">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Debit</th>
                  <th>Credit</th>
                  <th>Balance</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {view.entries.map((e) => (
                  <tr key={e.revision}>
                    <td>
                      {e.kind === 'FUND'
                        ? 'Test funding'
                        : e.kind === 'BUY_BONUS'
                          ? 'Feeding Frenzy'
                          : e.kind === 'MINE_ENTRY'
                            ? 'Portal Hunt entry'
                            : e.kind === 'MINE_PAY'
                              ? 'Portal Hunt payout'
                              : e.kind === 'HIGHER_ENTRY'
                                ? 'Higher or Uglier entry'
                                : e.kind === 'HIGHER_PAY'
                                  ? 'Higher or Uglier payout'
                                  : 'Maw spin'}
                    </td>
                    <td>{fmt(e.stake)}</td>
                    <td>{fmt(e.award)}</td>
                    <td>{fmt(e.balance)}</td>
                    <td>
                      {new Date(e.createdAt).toLocaleString('en-US', {
                        timeZone: 'America/Toronto',
                        timeZoneName: 'short',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
