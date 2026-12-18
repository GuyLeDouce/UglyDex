'use client';

import { ArcadeCreditReading } from './arcade-runtime';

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

export function ArcadePracticeWallet({
  initial,
  showCounter,
}: {
  initial: View | null;
  showCounter?: boolean;
}) {
  const [view, setView] = useState(initial);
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

  return (
    <>
      {showCounter && (
        <ArcadeCreditReading
          mode="practice"
          balance={view?.enabled ? view.state.balance : null}
        />
      )}
      <section className="panel">
        <h2>Arcade Practice Credits</h2>
        {view ? (
          <p className="arcade-wallet-balance">{fmt(view.state.balance)}</p>
        ) : (
          <p>Practice wallet unavailable.</p>
        )}
        <p className="arcade-muted">
          Shared across all four games. Practice starts at 1,000 Credits and
          resets to 1,000 when the balance drops below 10 after the current
          round or bonus settles. Practice Credits have no redemption value.
        </p>
        {view && !view.enabled && <p>Practice is paused.</p>}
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
        <h2 id={showCounter ? 'credit-activity' : undefined}>
          Recent practice activity
        </h2>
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
                      {e.kind === 'WEEKLY_PRIZE'
                        ? 'Weekly leaderboard prize'
                        : e.kind === 'RESET'
                          ? 'Practice balance reset'
                          : e.kind === 'FUND'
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
                                      : e.kind === 'QUIZ_ENTRY'
                                        ? 'InSquigniation entry'
                                        : e.kind === 'QUIZ_PAY'
                                          ? 'InSquigniation payout'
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
