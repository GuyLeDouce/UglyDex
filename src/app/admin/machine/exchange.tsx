import { useState, useEffect } from 'react';
import {
  ahead,
  available,
  brackets,
  cap,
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
}: {
  game: Game;
  id: number;
  art: Record<string, string>;
  exit: () => void;
  claim: (b: number, cash: boolean) => void;
  queue: (b: number) => void;
}) {
  const [cash, setCash] = useState(false);
  const [slot, choose] = useState(0);
  const [frame, tick] = useState(0);
  const p = game.players[id],
    left = cap - game.stats.redeemed;
  const stock = inventory(game, slot),
    item = stock[frame % stock.length],
    cost = cash ? rates[slot][0] : brackets[slot],
    balance = cash ? available(p) : p.symbols;
  const short = balance < cost;
  const reason = short
    ? 'Need ' + (cost - balance) + ' more' + (cash ? ' exchangeable' : '')
    : cash
      ? game.reserve < rates[slot][1]
        ? 'Reserve too low'
        : ''
      : !left
        ? 'Monthly cap reached'
        : !item
          ? 'No stock'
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
    <div className={'vault' + (cash ? ' gold' : '')}>
      <div className="vnav">
        <button onClick={exit}>← Machine</button>
        <small>Admin demo · M{game.month}</small>
        <span>{money(p.balance)}</span>
      </div>
      <div className="vbody">
        <div className="vdisplay">
          <small>◈　SIMULATED VAULT　◈</small>
          <h1>
            Malformed <span>Exchange</span>
          </h1>
          <div className="vportal" aria-hidden="true">
            <div className="vsun" />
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
              {cash ? '$' : !item ? '?' : null}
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
                  : 'Vault empty'}
            </div>
          </div>
          <div className="vcaption">
            {cash
              ? 'Instant demo credit'
              : item
                ? 'Preview · ' + money(item.price) + ' · Random draw'
                : 'Add demo stock in Economy'}
          </div>
        </div>
        <div className="vdesk">
          <div className="vbalances">
            {[
              ['SQUIG', p.symbols],
              ['Protected', p.protected],
              ['Exchangeable', available(p)],
            ].map(([name, n]) => (
              <div key={name}>
                <small>{name}</small>
                {n}
              </div>
            ))}
          </div>
          <div className="vlimit">
            <span>
              {left} of {cap} Squigs left this month
            </span>
            <div>
              {Array.from({ length: cap }, (_, i) => (
                <i key={i} className={i < left ? 'lit' : ''} />
              ))}
            </div>
          </div>
          <div className="vtabs">
            {['Squig vault', '$CHARM'].map((n, i) => (
              <button
                key={n}
                aria-pressed={cash === !!i}
                onClick={() => {
                  setCash(!!i);
                  choose(0);
                  tick(0);
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="vchoices">
            {brackets.map((n, i) => {
              const count = inventory(game, i).length;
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
                      ? available(p) >= rates[i][0]
                        ? 'Ready'
                        : 'Locked'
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
              ? 'Only exchangeable symbols can buy simulated $CHARM. No monthly slot is used.'
              : 'Random draw within the selected $CHARM range. Protected symbols are used first. Fewer previous wins get priority.'}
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
              Three welcome symbols, the extra first-hit symbol, previous
              versions’ balances and extra boost drops on Low, Classic and High
              are for Squigs only. Other earned symbols work in both tabs.
              Unspent symbols carry over. One queue request per profile. Queued
              draws run from Economy and appear in History.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}
