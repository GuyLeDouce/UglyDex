import { unlimited } from './prizes';
import { useState } from 'react';
import {
  advance,
  rewardTier,
  threshold,
  slots,
  closeDip,
  eligibleDip,
  available,
  brackets,
  freeCollector,
  money,
  names,
  classic,
  order,
  liability,
  rates,
  settle,
  creditIncome,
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
  const [batch, setBatch] = useState<Upgrade | 'mixed'>(classic);
  const cap = g.cap;
  const m = g.stats,
    [c, u] = m.modes;
  const net =
    m.shopRevenue +
    m.dipRevenue -
    m.welcomePaid +
    c.inflow +
    u.inflow -
    c.outflow -
    u.outflow -
    m.payouts;
  const due = g.players.reduce((n, p) => n + liability(p), 0);
  const queued = g.players.filter((p) => p.request >= 0);
  const selected = batch === 'mixed' ? null : offers[batch];
  const free = summary(freeCollector, 0);

  const cashOnly = summary(unlimited, 500);
  const chain = (free.expectedTickets * 5) / 3;
  const waiting = g.players.filter((p) => p.symbols >= 5);
  const total = g.players.reduce((n, p) => n + p.symbols, 0);
  const fmt = (n: number) => n.toLocaleString('en-US');
  return (
    <div className="v4dash">
      <p>
        Week {g.week} · Simulated community · Includes {c.forced + u.forced}{' '}
        forced turns
      </p>
      <p>
        Up to {cap * 52} Squigs over 52 weeks at this cap, subject to stock and
        demand. Each profile gets 3–8 weekly free turns plus 1–6 paid turns by
        tier.
      </p>
      <div className="vmeters">
        {(
          [
            ['Weekly Squigs', m.redeemed, cap],
            ['Paid turns', c.paid, g.players.reduce((n, p) => n + p.limit, 0)],
            ['Potential exchanges / reserve', due, g.reserve],
          ] as const
        ).map(([name, used, limit]) => (
          <div key={name}>
            <small>{name}</small>
            <span>
              {fmt(used)} / {fmt(limit)}
            </span>
            <progress
              aria-label={name}
              value={Math.min(used, limit)}
              max={limit || 1}
            />
          </div>
        ))}
      </div>
      <div className="v4tiles">
        {[
          ['Demo reserve', fmt(g.reserve)],
          ['Net $CHARM retained', fmt(net)],
          ['Exchange paid', fmt(m.payouts)],
          ['Outstanding $CHARM value', fmt(due)],
          ['Reserve after exchanges', fmt(g.reserve - due)],
          ['Queued requests', queued.length],
          [
            'Extreme used',
            g.players.filter((p) => p.extremeUsed).length + ' / 40',
          ],
          [
            'Unique winners · all weeks',
            g.players.filter((p) => p.redemptions + p.dipWins > 0).length,
          ],
          ['Converted to $CHARM', m.converted],
          ['Demo income', fmt(m.income)],
          ['Admin funding', fmt(m.funding)],
          ['Welcome paid', fmt(m.welcomePaid)],
          ['Holder boosts in payouts', fmt(m.boosts)],
          ['Shop sales', fmt(m.shopRevenue)],
          ['Lucky Dip sales', fmt(m.dipRevenue)],
          [
            'First Two completed',
            g.players.filter((p) => p.earned >= 2).length,
          ],
          ['Participation', m.active.length + ' / ' + g.players.length],
          ['Redemptions', m.redeemed + ' / ' + cap],
          ['SQUIG symbols issued', c.squigs],
          ['Spent on Squigs', m.spent],
          ['Symbols held', total],
          ['Weekly free turns used', m.weekly],
          ['Streak awards last week', g.previous[0]?.guarantees ?? 0],
          [
            'Streak awards pending',
            g.players.filter(
              (p) => p.dry + 1 >= threshold(p) && !p.weeklyFree && !p.hit,
            ).length,
          ],
          ['Cabinet symbols spent', m.cosmetics],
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
        Initial reserve {money(startingReserve)} · Collectors start with zero
        symbols. Positive net means currency removed from player balances. NFT
        value is shown separately.
      </p>
      <h3>Lucky Dip</h3>
      <p>
        {m.entries.length} entered ·{' '}
        {m.closed
          ? m.outcome
          : eligibleDip(g).length +
            ' funded · ' +
            slots(g) +
            ' vault slots free'}
      </p>
      <p>
        One shared weekly slot. Closing the draw runs the vault queue even
        without a sale. Advancing closes any open draw automatically.
      </p>
      <button
        className="v4action"
        disabled={m.closed}
        onClick={() => change(closeDip)}
      >
        {m.closed ? 'Draw closed' : 'Close Lucky Dip & process queue'}
      </button>
      <h3>Malformed Exchange</h3>
      <p>
        Outstanding value uses each profile’s best available bundles. All
        symbols are exchangeable. Net retained includes conversions and excludes
        demo income.
      </p>
      {due > g.reserve && (
        <p role="alert">
          Reserve cannot cover every exchange. Short by {money(due - g.reserve)}
          .
        </p>
      )}
      {rates.map(([n, amount], i) => (
        <div key={n} className="mxline">
          <span>
            ◉ × {n} → {money(amount)}
          </span>
          <b>{m.exchanges[i]} paid</b>
        </div>
      ))}
      <p>
        Queue priority goes to the fewest lifetime wins. Ties are drawn
        randomly. Empty brackets stay queued.
      </p>
      <button
        className="v4action"
        disabled={!queued.some((p) => available(g, p.request)) || !slots(g)}
        onClick={() => change(settle)}
      >
        Process queue · {queued.length}
      </button>
      <div className="v4grid">
        <b>Week {g.week}</b>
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
          <span>Regular spins banked</span>
          {[0, 1].map((i) => (
            <span key={i}>{g.players.reduce((n, p) => n + p.bonus[i], 0)}</span>
          ))}
        </div>
      </div>
      <h3>Inventory & eligibility</h3>
      {brackets.map((cost, b) => {
        const count = available(g, b);
        const capacity = Math.min(
          count,
          slots(g),
          g.players.reduce((a, p) => a + Math.floor(p.symbols / cost), 0),
        );
        return (
          <div className="mxline" key={cost}>
            <div>
              {cost} icons · {ranges[b]}
              <small>
                {queued.filter((p) => p.request === b).length} queued ·{' '}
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
      <h3>Tier free spins</h3>
      <p>
        Paid stars stay with their risk. Extreme sets credit High. Counts show
        grants and plays this week, plus all unspent turns.
      </p>
      {order.map((i) => (
        <div key={i} className="mxline">
          <span>
            {packages[i]}
            <small>
              {g.players.reduce((a, p) => a + p.tierTickets[i], 0)} partial
              stars
            </small>
          </span>
          <b>
            {i === 3
              ? '→ High'
              : m.tierIssued[i] +
                ' issued · ' +
                m.tierPlayed[i] +
                ' used · ' +
                g.players.reduce((a, p) => a + p.tierSpins[i], 0) +
                ' left'}
          </b>
        </div>
      ))}
      <h3>Crack &amp; Collect</h3>
      <p>
        Tier turns use standard prizes. Their stars earn regular turns, which
        generate {chain.toFixed(2)} further turns on average. Long-run estimates
        assume completed sets and enough reserve. $CHARM Only averages{' '}
        {money(
          Math.round(
            cashOnly.expectedCash / (1 - (cashOnly.expectedTickets * 5) / 3),
          ),
        )}{' '}
        per paid spin.
      </p>
      <p>
        Base examples exclude holder cash bonuses. Below, boosted payouts
        include repeat free spins and value every symbol at the best ten-symbol
        rate. Excludes the one-time first-hit extra and NFT values.
      </p>
      {order.map((i) => {
        const profile = summary(offers[i].boosted, costs[i]);
        const tier = summary(offers[rewardTier(i)].standard, 0);
        const grants = (profile.expectedTickets * 5) / 3;
        const turns = (grants * tier.expectedTickets * 5) / 3 / (1 - chain);
        const perSymbol = rates[3][1] / rates[3][0];
        const gross =
          profile.expectedCash +
          grants * tier.expectedCash +
          turns * free.expectedCash +
          perSymbol *
            (profile.expectedSymbols +
              grants * tier.expectedSymbols +
              turns * free.expectedSymbols);
        return (
          <div className="mxline" key={i}>
            <div>
              {packages[i]} · {profile.multi}% multi-prize
              <small>
                {i === 3 ? 'Extreme' : 'Boosted'} ·{' '}
                {gross > costs[i] ? 'Above fee' : 'Within fee'}
              </small>
            </div>
            <b>{money(Math.round(gross))}</b>
          </div>
        );
      })}
      <p role="alert">
        Simulation only. Track the reserve after exchanges and free spins.
        Batches stop at the reserve check or 500 turns per profile.
      </p>
      <h3>Run a community test</h3>
      <p>
        All paid Collector turns ·{' '}
        {order.map((i) => packages[i] + ' ' + c.packages[i]).join(' · ')}. Net
        currency wins {c.wins}.
      </p>
      <label>
        Batch risk per paid spin
        <select
          value={batch}
          onChange={(e) =>
            setBatch(
              e.target.value === 'mixed'
                ? 'mixed'
                : (+e.target.value as Upgrade),
            )
          }
        >
          <option value="mixed">Mixed risks + Exchange</option>
          {order.map((i) => (
            <option key={i} value={i}>
              {packages[i]} · {money(costs[i])}
            </option>
          ))}
        </select>
      </label>
      {batch === 'mixed' || !selected ? (
        <p>
          Mixed mode enters 80% of funded profiles if the draw is open, closes
          it, then plays Extreme first when affordable. Then 25% Low, 60%
          Classic, 15% High, stepping down to Starter as needed. Ten collectors
          pursue $CHARM. The rest target the four vault brackets. Half of
          blocked requests try a cash fallback with earned symbols.
        </p>
      ) : (
        <p>
          Net win · {summary(selected.boosted, costs[batch]).win}% boosted /{' '}
          {summary(selected.standard, costs[batch]).win}% standard · Max{' '}
          {money(summary(selected.standard, costs[batch]).max)}.{' '}
          {batch === 3
            ? 'One paid turn per collector. Guaranteed 1–10 SQUIG.'
            : ''}{' '}
          Single-risk batches target 5 or 10 symbols.
        </p>
      )}
      <p>
        Uses remaining affordable Collector turns and free spins, then processes
        requests. Reset with weekly income only in Admin controls to test with
        the welcome bonus and no 120K opening balance. Weekly income is 7/30 of
        the estimated 30-day tier average, rounded to the nearest $CHARM. Credit
        it once per simulated week.
      </p>
      <button
        className="v4action"
        disabled={!!m.income}
        onClick={() => change(creditIncome)}
      >
        {m.income ? 'Demo income credited' : '+ Credit weekly income'}
      </button>
      <button
        className="v4action"
        onClick={() => change((d) => simulate(d, batch))}
      >
        Run remaining Collector spins
      </button>
      <button className="v4action" onClick={() => change(advance)}>
        Advance to week {g.week + 1}
      </button>
      <p>
        Advancing forfeits unused paid plays. It renews the First Three Boost
        and 3–8 weekly free turns. The selected cap, symbols, earned free spins,
        inventory and balances carry over.
      </p>
      {g.previous.length > 0 && (
        <>
          <h3>Previous weeks · Net $CHARM</h3>
          {g.previous.map((s, i) => (
            <div key={i} className="mxline">
              <span>
                Week {g.week - 1 - i} · {s.redeemed} Squigs · {fmt(s.payouts)}{' '}
                exchanged · {s.outcome} · Shop {fmt(s.shopRevenue)} · Awards{' '}
                {s.guarantees}
              </span>
              <b>
                {fmt(
                  s.modes.reduce(
                    (n, t) => n + t.inflow - t.outflow,
                    s.shopRevenue + s.dipRevenue - s.welcomePaid - s.payouts,
                  ),
                )}
              </b>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
