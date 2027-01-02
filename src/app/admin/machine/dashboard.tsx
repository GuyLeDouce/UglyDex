import { useState } from 'react';
import {
  advance,
  brackets,
  cap,
  inventory,
  money,
  names,
  classic,
  offers,
  summary,
  packages,
  costs,
  type Upgrade,
  ranges,
  restock,
  simulate,
  startingReserve,
  type Game,
} from './demo';

export function Dashboard({
  game: g,
  change,
}: {
  game: Game;
  change: (fn: (draft: Game) => void) => void;
}) {
  const [batch, setBatch] = useState<Upgrade>(classic);
  const m = g.stats,
    [c, u] = m.modes;
  const net = c.inflow + u.inflow - c.outflow - u.outflow;
  const waiting = g.players.filter((p) => p.symbols >= 5);
  const total = g.players.reduce((n, p) => n + p.symbols, 0);
  const fmt = (n: number) => n.toLocaleString('en-US');
  return (
    <div className="v4dash">
      <p>
        Month {g.month} · Simulated community · Includes {c.forced + u.forced}{' '}
        forced turns
      </p>
      <div className="v4tiles">
        {[
          ['Demo reserve', fmt(g.reserve)],
          ['Net $CHARM retained', fmt(net)],
          ['Participation', m.active.length + ' / ' + g.players.length],
          ['Redemptions', m.redeemed + ' / ' + cap],
          ['SQUIG symbols issued', c.squigs],
          ['Symbols redeemed', m.spent],
          ['Symbols held', total],
          ['Collectors holding 5+', waiting.length],
          ['Listing value redeemed', fmt(m.listingValue)],
          ['Net since launch', fmt(g.reserve - startingReserve)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            {v}
          </div>
        ))}
      </div>
      <p>
        Initial reserve {money(startingReserve)} · 120 starter symbols excluded
        from monthly issuance. Positive net means currency removed from player
        balances. NFT value is shown separately.
      </p>
      {g.reserve + costs[3] < summary(offers[3].standard, costs[3]).max && (
        <p role="alert">
          Extreme unavailable. A spin requires enough funds for its maximum
          payout.
        </p>
      )}
      <div className="v4grid">
        <b>Month {g.month}</b>
        <b>Collector</b>
        <b>$CHARM only</b>
        {(['paid', 'free', 'tickets', 'inflow', 'outflow'] as const).map(
          (key, i) => (
            <div key={key}>
              <span>
                {
                  [
                    'Paid spins',
                    'Free spins',
                    'FREE icons',
                    '$CHARM in',
                    '$CHARM paid',
                  ][i]
                }
              </span>
              {m.modes.map((s, j) => (
                <span key={names[j]}>{fmt(s[key])}</span>
              ))}
            </div>
          ),
        )}
        <div>
          <span>Free spins banked</span>
          {[0, 1].map((i) => (
            <span key={i}>{g.players.reduce((n, p) => n + p.bonus[i], 0)}</span>
          ))}
        </div>
      </div>
      <h3>Inventory & eligibility</h3>
      {brackets.map((cost, b) => {
        const count = inventory(g, b).length;
        const capacity = Math.min(
          count,
          cap - m.redeemed,
          g.players.reduce((a, p) => a + Math.floor(p.symbols / cost), 0),
        );
        return (
          <div className="mxline" key={cost}>
            <div>
              {cost} icons · {ranges[b]}
              <small>
                {count ? count + ' available' : 'OUT OF STOCK'} ·{' '}
                {g.players.filter((p) => p.symbols >= cost).length} eligible ·
                Up to {capacity} now
              </small>
            </div>
            <button
              className="v4action"
              onClick={() => change((d) => restock(d, b))}
            >
              + Demo stock
            </button>
          </div>
        );
      })}
      <p>
        Capacity assumes only that bracket is redeemed. Eligibility overlaps
        across brackets. Stock starts with nine sample listings. Added stock
        uses demo IDs and sample art. No automatic restocking.
      </p>
      <h3>Run a community test</h3>
      <p>
        V4.3 paid Collector turns ·{' '}
        {packages.map((name, i) => name + ' ' + c.packages[i]).join(' · ')}. Net
        currency wins {c.wins}.
      </p>
      <label>
        Batch risk per paid spin
        <select
          value={batch}
          onChange={(e) => setBatch(+e.target.value as Upgrade)}
        >
          {packages.map((name, i) => (
            <option key={name} value={i}>
              {name} · {money(costs[i])}
            </option>
          ))}
        </select>
      </label>
      <p>
        Net win chance · {summary(offers[batch].boosted, costs[batch]).win}%
        boosted / {summary(offers[batch].standard, costs[batch]).win}% standard
        · Jackpot {money(summary(offers[batch].standard, costs[batch]).max)}
      </p>
      <p>
        Use remaining affordable Collector spins and bonuses across all 40
        profiles, then try redemptions in random order. 28 profiles target five
        symbols and 12 target ten. No income or refill is assumed.
      </p>
      <button
        className="v4action"
        onClick={() => change((d) => simulate(d, batch))}
      >
        Run remaining Collector spins
      </button>
      <button className="v4action" onClick={() => change(advance)}>
        Advance to month {g.month + 1}
      </button>
      <p>
        Advancing forfeits unused paid plays. It renews the First Three Boost
        and shared cap. Symbols, free spins, inventory and balances carry over.
      </p>
      {g.previous.length > 0 && (
        <>
          <h3>Previous months · Net $CHARM</h3>
          {g.previous.map((s, i) => (
            <div key={i} className="mxline">
              <span>
                Month {g.month - 1 - i} · {s.redeemed} Squigs
              </span>
              <b>
                {fmt(s.modes.reduce((n, t) => n + t.inflow - t.outflow, 0))}
              </b>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
