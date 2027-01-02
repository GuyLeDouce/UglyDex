import { Ribbon } from './shell';
import { useState, useEffect } from 'react';
import {
  ahead,
  slots,
  reserved,
  available,
  enterDip,
  eligibleDip,
  closeDip,
  dipPrice,
  brackets,
  inventory,
  money,
  ranges,
  rates,
  type Game,
} from './demo';

export function Exchange({
  game,
  id,
  art,
  exit,
  claim,
  queue,
  initialDip,
  change,
}: {
  game: Game;
  id: number;
  art: Record<string, string>;
  exit: () => void;
  claim: (b: number, cash: boolean) => void;
  initialDip: boolean;
  change: (fn: (g: Game) => void) => void;
  queue: (b: number) => void;
}) {
  const [tab, setTab] = useState(initialDip ? 1 : 0);
  const dip = tab === 1,
    cash = tab === 2,
    s = game.stats,
    entered = s.entries.includes(id);
  const [slot, choose] = useState(0);
  const [frame, tick] = useState(0);
  const cap = game.cap;
  const p = game.players[id],
    left = cap - game.stats.redeemed;
  const stock =
      dip && s.closed ? (s.dipItem ? [s.dipItem] : []) : inventory(game, slot),
    item = stock[frame % stock.length],
    cost = cash ? rates[slot][0] : brackets[slot],
    balance = p.symbols;
  const short = balance < cost;
  const reason = short
    ? 'Need ' + (cost - balance) + ' more SQUIG'
    : cash
      ? game.reserve < rates[slot][1]
        ? 'Reserve too low'
        : ''
      : !left
        ? 'Weekly cap reached'
        : !slots(game)
          ? 'Slot held for Lucky Dip'
          : !available(game, slot)
            ? item
              ? 'Last listing held for Lucky Dip'
              : 'No stock'
            : ahead(game, id)
              ? 'Priority queue first'
              : '';
  const canQueue = !cash && !short && !!reason && p.request !== slot;
  useEffect(() => {
    if (
      cash ||
      stock.length < 2 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const interval = setInterval(() => tick((f) => f + 1), 3000);
    return () => clearInterval(interval);
  }, [cash, stock.length, slot]);
  return (
    <div className={'vault' + (cash || dip ? ' gold' : '')}>
      <div className="vnav">
        <button onClick={exit}>← Machine</button>
        <small>Admin demo · W{game.week}</small>
        <span>{money(p.balance)}</span>
      </div>
      <div className="vbody">
        <div className="vdisplay">
          <h1
            className="sqTitle"
            style={{ backgroundImage: 'url("' + art['exchange-title'] + '")' }}
          >
            <span>Malformed Exchange</span>
          </h1>
          <div className="vportal" aria-hidden="true">
            <div className="vsun" />
            <div className="sqCrew">
              <i />
              <i />
            </div>
            <div className="vring" />
            <div className="vbezel" />
            <div
              className="vwindow"
              key={cash ? 'c' + slot : (item?.id ?? slot)}
              style={
                item && !cash
                  ? { backgroundImage: 'url("' + art[item.token] + '")' }
                  : undefined
              }
            >
              {cash ? <i className="sqCoin" /> : !item ? '?' : null}
            </div>
            <div className="veyes">
              <i />
              <i />
              <i />
            </div>
            <div className="vplate">
              {cash
                ? money(rates[slot][1])
                : item
                  ? 'Squig ' + item.id
                  : dip && s.closed
                    ? 'No sale'
                    : 'Vault empty'}
            </div>
          </div>
          <div className="vcaption">
            {cash
              ? 'Instant demo credit'
              : item
                ? dip && s.closed
                  ? 'Lucky Dip winner · ' + money(dipPrice)
                  : 'Preview · ' + money(item.price) + ' · Random draw'
                : dip && s.closed
                  ? 'Draw closed'
                  : 'Add demo stock in Economy'}
          </div>
        </div>
        <div className="vdesk">
          <div className="vbalances">
            <div>
              <small>SQUIG symbols</small>
              {p.symbols}
            </div>
          </div>
          <div className="vlimit">
            <span>
              {left} of {cap} Squigs left this week
            </span>
            <div>
              {Array.from({ length: cap }, (_, i) => (
                <i key={i} className={i < left ? 'lit' : ''} />
              ))}
            </div>
          </div>
          <div className="vtabs">
            {['Squig vault', 'Lucky Dip', '$CHARM'].map((n, i) => (
              <button
                key={n}
                aria-pressed={tab === i}
                onClick={() => {
                  setTab(i);
                  choose(0);
                  tick(0);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          {dip ? (
            <div className="dip49">
              <small>Weekly draw · Under 100K</small>
              <h2>
                <Ribbon />
                Lucky Dip
              </h2>
              <p>
                One random Squig. Only the winner pays {money(dipPrice)}. One
                entry per demo collector. Fewest prior Dip wins first, then a
                random tie-break.
              </p>
              <div className="dipCount">
                {s.entries.length} entered ·{' '}
                {s.closed
                  ? 'Draw closed'
                  : eligibleDip(game).length + ' funded'}{' '}
                · {p.dipWins} wins for you
              </div>
              {s.closed ? (
                <p role="status">{s.outcome}</p>
              ) : (
                <>
                  <button
                    className="mxcta"
                    disabled={
                      !reserved(game) || (!entered && p.balance < dipPrice)
                    }
                    onClick={() =>
                      change((d) => {
                        if (entered)
                          d.stats.entries = d.stats.entries.filter(
                            (i) => i !== id,
                          );
                        else enterDip(d, id);
                      })
                    }
                  >
                    {!reserved(game)
                      ? 'Draw unavailable'
                      : entered
                        ? 'Entered · Withdraw'
                        : p.balance < dipPrice
                          ? 'Need 30,000 $CHARM'
                          : 'Enter Lucky Dip'}
                  </button>
                  <p>
                    Keep 30K until the draw. If nobody can buy, the vault queue
                    gets the slot. No charge. The draw closes at week end.
                  </p>
                  <button className="v4action" onClick={() => change(closeDip)}>
                    Admin · Close draw &amp; process queue
                  </button>
                </>
              )}
              {game.previous[0]?.outcome && (
                <p>Last week · {game.previous[0].outcome}</p>
              )}
            </div>
          ) : (
            <>
              {reserved(game) && !cash && (
                <p>One slot and one under-100K listing held for Lucky Dip.</p>
              )}
              <div className="vchoices">
                {brackets.map((n, i) => {
                  const count = available(game, i);
                  return (
                    <button
                      key={i}
                      aria-pressed={slot === i}
                      onClick={() => {
                        choose(i);
                        tick(0);
                      }}
                    >
                      <b>◉ × {cash ? rates[i][0] : n}</b>
                      <span>{cash ? money(rates[i][1]) : ranges[i]}</span>
                      <small>
                        {cash
                          ? p.symbols >= rates[i][0]
                            ? 'Ready'
                            : 'Need ' + (rates[i][0] - p.symbols) + ' more'
                          : count + ' left'}
                      </small>
                    </button>
                  );
                })}
              </div>
              <button
                className="mxcta"
                disabled={!!reason && !canQueue}
                onClick={() => (canQueue ? queue(slot) : claim(slot, cash))}
              >
                {canQueue
                  ? (p.request >= 0 ? 'Switch queue' : 'Join queue') +
                    ' · ' +
                    reason
                  : reason ||
                    (cash
                      ? 'Exchange ' + cost + ' for ' + money(rates[slot][1])
                      : 'Redeem ' + cost + ' · Random Squig')}
              </button>
              <p>
                {cash
                  ? 'Exchange any SQUIG symbols for simulated $CHARM. No weekly slot is used.'
                  : 'Random draw within the selected $CHARM range. Fewer previous wins get priority.'}
              </p>
              {p.request >= 0 && (
                <p className="vqueued">
                  Queued for {ranges[p.request]} · Spending below{' '}
                  {brackets[p.request]} cancels your place.{' '}
                  <button onClick={() => queue(-1)}>Leave queue</button>
                </p>
              )}
              <details>
                <summary>How symbols work</summary>
                <p>
                  Lucky Dip uses only demo $CHARM. Choose a Squig or simulated
                  $CHARM. Unspent symbols carry over. One queue request per
                  profile. Queued draws run from Economy and appear in History.
                </p>
              </details>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
