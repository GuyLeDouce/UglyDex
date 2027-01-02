import { Ribbon } from './shell';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  brackets,
  packages,
  levels,
  money,
  type Result,
  type Bundle,
  type replay,
  type Upgrade,
} from './demo';
import './collect.css';

type Token = 'coin' | 'jackpot' | 'free' | 'squig';
export function tokens(b: Bundle): Token[] {
  const list: Token[] = [];
  if (b.value) list.push(b.jackpot ? 'jackpot' : 'coin');
  for (let i = 0; i < b.count; i++) list.push('squig');
  for (let i = 0; i < b.tickets; i++) list.push('free');
  return list;
}
export function Medal({ kind }: { kind: Token }) {
  const coin = kind === 'coin' || kind === 'jackpot';
  return (
    <span className={'ccMedal ' + kind} aria-hidden="true">
      <svg viewBox="0 0 100 100">
        {coin ? (
          <image href="/claim/charm-coin.webp" width="100" height="100" />
        ) : (
          <>
            {kind === 'free' ? (
              <g stroke="#0a1020" strokeWidth="4" strokeLinejoin="round">
                <path
                  d="M50 5Q55 5 66 32L94 36Q99 39 77 61L81 91Q79 96 50 80L20 93Q14 92 23 61L4 40Q1 34 34 32Q46 4 50 5Z"
                  fill="#4ef7af"
                />
                <path
                  d="M21 88L49 70L78 85L73 63L90 43L74 56L65 61L28 61Z"
                  fill="#03b797"
                  stroke="none"
                />
                <path
                  d="M42 29Q47 13 51 13M12 40L22 39"
                  fill="none"
                  stroke="white"
                  strokeLinecap="round"
                />
                <path d="M24 84l6-7m-4 7 3-3m44 1-2-4" strokeWidth="2" />
              </g>
            ) : (
              <g stroke="#100a1a" strokeWidth="4">
                <circle cx="50" cy="50" r="47" fill="#ffdc0a" />
                <circle cx="50" cy="50" r="39" fill="#408aff" />
                <path
                  d="M16 64Q47 91 84 62A37 37 0 0 1 16 64Z"
                  fill="#1a58cf"
                  stroke="none"
                />
                <path
                  d="M26 29Q38 16 53 18M60 19l3 1"
                  fill="none"
                  stroke="white"
                  strokeLinecap="round"
                />
                <path
                  d="M30 72Q47 84 68 73"
                  stroke="#90ddff"
                  fill="none"
                  strokeWidth="3"
                />
              </g>
            )}
            <path d="M18 45Q50 21 82 45L75 62Q50 71 25 62Z" fill="#2a1145" />
            {[29, 50, 71].map((x, i) => (
              <g
                key={x}
                transform={
                  'translate(' +
                  x +
                  ' ' +
                  (i === 1 ? 47 : 52) +
                  ') rotate(' +
                  (i - 1) * 14 +
                  ')'
                }
              >
                <ellipse
                  rx="11"
                  ry="14"
                  fill="white"
                  stroke="#18092f"
                  strokeWidth="3"
                />
                <ellipse rx="6" ry="9" fill="#18092f" />
                <circle cx="2" cy="-4" r="3" fill="white" />
              </g>
            ))}
          </>
        )}
      </svg>
    </span>
  );
}
const dest = (k: Token) =>
  k === 'free' ? 2 : k === 'coin' || k === 'jackpot' ? 0 : 1;
export type Progress = { opened: boolean; picked: number[] };
export function Collect({
  result: r,
  progress,
  save,
  back,
  visit,
  again,
  next,
  choices,
  onSwitch,
  showRecap,
  sound,
}: {
  result: Result & { bundle: Bundle };
  progress: Progress;
  save: (x: Progress) => void;
  back: () => void;
  visit: () => void;
  again: () => void;
  next: ReturnType<typeof replay>;
  choices: ReturnType<typeof replay>[];
  onSwitch: (tier: Upgrade) => void;
  showRecap?: (visible: boolean) => void;
  sound: (kind: Token, n: number) => void;
}) {
  const awardName =
    r.bundle.rewardTier === undefined
      ? ''
      : packages[r.bundle.rewardTier] + ' ';
  const b = r.bundle,
    list = tokens(b);
  const board = useRef<HTMLDivElement>(null);
  const taken = useRef(new Set(progress.picked));
  const [arrived, arrive] = useState(progress.picked);
  const [notice, notify] = useState('');
  const [done, finish] = useState(arrived.length === list.length);
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      for (const id of timers.current) clearTimeout(id);
    },
    [],
  );
  const later = (fn: () => void, ms: number) =>
    timers.current.push(window.setTimeout(fn, ms));
  const picked = arrived.map((i) => list[i]);
  const gold = picked.some((k) => dest(k) === 0) ? b.value : 0;
  const symbols = picked.filter((k) => dest(k) === 1).length;
  const stars = picked.filter((k) => k === 'free').length;
  const unlocked = Math.floor((b.startTickets + stars) / 3) * 5;
  const reached = brackets
    .filter((n) => b.startSymbols < n && b.startSymbols + symbols >= n)
    .at(-1);
  const names = {
    coin: money(b.value),
    jackpot: 'Jackpot · ' + money(b.value),
    squig: 'SQUIG',
    free: 'FREE symbol',
  };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function take(all: boolean, index = 0) {
    const todo = list
      .map((_, i) => i)
      .filter((i) => (all || i === index) && !taken.current.has(i));
    if (!todo.length) return;
    const still = reduced();
    for (const i of todo) taken.current.add(i);
    save({ opened: true, picked: [...taken.current] });
    try {
      if (!still) navigator.vibrate?.(all ? 32 : 16);
    } catch {
      // Optional haptics may be blocked by browser policy.
    }
    todo.forEach((i, n) => {
      const k = list[i],
        delay = still ? 0 : n * 58;
      const item =
        board.current?.querySelectorAll<HTMLButtonElement>('.ccItem')[i];
      const target =
        board.current?.querySelectorAll<HTMLDivElement>('.ccMeter')[dest(k)];
      if (!still && item && target) {
        const a = item.getBoundingClientRect(),
          z = target.getBoundingClientRect();
        const x = z.left + z.width / 2 - a.left - a.width / 2,
          y = z.top + z.height / 2 - a.top - a.height / 2;
        item.style.zIndex = '5';
        item.animate(
          [
            { transform: 'scale(1)' },
            {
              transform: 'translateY(-15px) scale(1.35) rotateY(360deg)',
              offset: 0.38,
            },
            {
              transform:
                'translate(' +
                x * 0.5 +
                'px,' +
                (y * 0.65 - 25) +
                'px) scale(.8)',
              offset: 0.7,
            },
            {
              transform: 'translate(' + x + 'px,' + y + 'px) scale(.12)',
              opacity: 0,
            },
          ],
          { duration: 540, delay, fill: 'forwards', easing: 'ease-in-out' },
        );
      }
      later(() => {
        notify('+' + (dest(k) === 0 ? '' : '1 ') + names[k]);
        sound(k, taken.current.size - todo.length + n);
      }, delay);
      later(
        () => {
          arrive((prev) => [...prev, i]);
          if (!still)
            target?.animate(
              [
                { transform: 'scale(1.13)', filter: 'brightness(2)' },
                { transform: 'none' },
              ],
              { duration: 330 },
            );
        },
        delay + (still ? 0 : 540),
      );
    });
  }
  useEffect(() => {
    if (arrived.length !== list.length || done) return;
    const t = window.setTimeout(() => finish(true), reduced() ? 80 : 770);
    return () => clearTimeout(t);
  }, [arrived.length, list.length, done]);
  useEffect(() => {
    if (done && showRecap) showRecap(true);
  }, [done, showRecap]);
  const columns = list.length <= 3 ? list.length : list.length <= 9 ? 3 : 4;
  return (
    <div ref={board} className={'ccBoard ' + (list.length > 9 ? 'dense' : '')}>
      <small>
        {!r.cost && r.upgrade !== undefined
          ? packages[r.upgrade] + ' free spin'
          : 'Admin preview'}{' '}
        · {levels[r.level]} · Simulated
      </small>
      <h2>
        <Ribbon />
        {done
          ? b.jackpot
            ? r.upgrade === 3
              ? 'Extreme Jackpot!'
              : 'Holy fkn Ugly!'
            : 'Collected!'
          : 'Crack & Collect'}
      </h2>
      <div className="ccMeters">
        <div className="ccMeter">
          <small>$CHARM</small>
          {(r.balance - b.value + gold).toLocaleString('en-US')}
        </div>
        {!r.mode ? (
          <div className={'ccMeter ' + (reached ? 'ccReady' : '')}>
            <small>SQUIG</small>
            {b.startSymbols + symbols}
          </div>
        ) : (
          <div className="ccMeter">
            <small>Mode</small>Unlimited
          </div>
        )}
        <div className="ccMeter">
          <small>
            {r.cost && r.upgrade !== undefined ? packages[r.upgrade] + ' ' : ''}
            FREE
          </small>
          {(b.startTickets + stars) % 3} / 3
        </div>
      </div>
      {done ? (
        <div className="ccReceipt">
          <div className="ccIcons">
            {Array.from(new Set(list)).map((k) => (
              <Medal key={k} kind={k} />
            ))}
          </div>
          {(
            [
              ['$CHARM', b.value],
              ['SQUIG', b.count],
              ['FREE symbols', b.tickets],
              [awardName + 'free spins unlocked', b.spins],
            ] as const
          ).map(
            ([name, value]) =>
              value > 0 && (
                <div key={name}>
                  <span>{name}</span>
                  <b>+{value.toLocaleString('en-US')}</b>
                </div>
              ),
          )}
          {next.total > 0 && (
            <div>
              <span>Spins left</span>
              <b>
                {next.tier !== undefined
                  ? packages[next.tier] + ' '
                  : r.mode
                    ? ''
                    : next.weekly + ' weekly · '}
                {next.banked} banked
              </b>
            </div>
          )}
          <div>
            <span>
              {r.cost ? 'Fee ' + r.cost.toLocaleString('en-US') : 'Free spin'}
            </span>
            <b>Net {money(b.value - r.cost)}</b>
          </div>
        </div>
      ) : (
        <>
          <div
            className="ccField"
            style={{ '--cols': columns } as CSSProperties}
          >
            <div aria-hidden="true" className="mxburst">
              <i className="mxball" />
              <i className="mxball" />
            </div>
            {list.map((k, i) => (
              <button
                className="ccItem"
                key={i}
                aria-label={'Collect ' + names[k] + ' · ' + (i + 1)}
                disabled={progress.picked.includes(i)}
                onClick={() => take(false, i)}
                style={
                  {
                    visibility: arrived.includes(i) ? 'hidden' : 'visible',
                    '--i': i,
                    '--dx': ((columns - 1) / 2 - (i % columns)) * 95 + '%',
                    '--dy':
                      ((Math.ceil(list.length / columns) - 1) / 2 -
                        Math.floor(i / columns)) *
                        94 +
                      '%',
                  } as CSSProperties
                }
              >
                <span className="ccDrop">
                  <Medal kind={k} />
                  <b>
                    {dest(k) === 0
                      ? b.value.toLocaleString('en-US')
                      : k === 'free'
                        ? 'FREE'
                        : 'SQUIG'}
                  </b>
                </span>
              </button>
            ))}
          </div>
          <div
            className="ccNotice"
            aria-live="polite"
            key={notice + arrived.length}
          >
            {notice || 'Tap each prize to collect'}
          </div>
        </>
      )}
      <div className="ccMilestones" role="status">
        {unlocked > 0 && (
          <strong key={unlocked}>
            +{unlocked} {awardName}free spins!
          </strong>
        )}
        {reached && <strong>◉ {reached} · Squig milestone</strong>}
      </div>
      {done ? (
        <>
          {choices.some((c) => c.label && c.risk !== next.risk) && (
            <label className="ccSwitch">
              Switch tier
              <select
                value={next.risk}
                onChange={(e) => onSwitch(Number(e.target.value) as Upgrade)}
              >
                {choices.map((c) => (
                  <option key={c.risk} value={c.risk} disabled={!c.label}>
                    {packages[c.risk]} ·{' '}
                    {c.reason || (c.total ? c.total + ' free' : money(c.fee))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {showRecap ? (
            <button className="mxcta" onClick={() => showRecap(true)}>
              View weekly winnings
            </button>
          ) : (
            <button className="mxcta" onClick={again} disabled={!next.label}>
              {next.label || next.reason}
            </button>
          )}
          <div className="ccActions">
            <button onClick={back}>Back to machine</button>
            {!r.mode && (
              <button className={reached ? 'ccReady' : ''} onClick={visit}>
                Visit Exchange →
              </button>
            )}
          </div>
        </>
      ) : (
        <button
          className="ccAll"
          disabled={progress.picked.length === list.length}
          onClick={() => take(true)}
        >
          Collect all · {arrived.length}/{list.length}
        </button>
      )}
    </div>
  );
}
