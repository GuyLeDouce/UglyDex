'use client';
import { Creature } from './creature';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  fresh,
  spin,
  draw,
  tiers,
  money,
  prizes,
  label,
  levels,
  fee,
  available,
} from './demo';
import './machine.css';

type Result = NonNullable<ReturnType<typeof spin>>;
const colors = ['#d5d7ed', '#45f48d', '#42baff', '#ffc73a'];
export default function Machine({ art }: { art: Record<string, string> }) {
  const [g, setGame] = useState(() => fresh());
  const [forced, force] = useState(-1);
  const [history, log] = useState<Result[]>([]);
  const [phase, set] = useState<'ready' | 'rolling' | 'drop' | 'open'>('ready');
  const [panel, show] = useState<
    'Model B · Prizes & odds' | 'Admin controls' | 'Demo history'
  >('Admin controls');
  const dialog = useRef<HTMLDialogElement>(null);
  const reveal = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const crank = useRef<HTMLButtonElement>(null);
  const result = history[0];
  const locked = phase !== 'ready' || (!g.free && (!g.left || g.balance < fee));
  useEffect(() => () => clearTimeout(timer.current), []);
  function play() {
    if (locked) return;
    const r = spin(g, forced < 0 ? draw() : forced);
    if (!r) return;
    force(-1);
    log([r, ...history]);
    set('rolling');
    timer.current = window.setTimeout(
      () => {
        set('drop');
        reveal.current?.showModal();
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 2440,
    );
  }
  function open() {
    if (phase !== 'drop') return;
    setGame(result.next);
    set('open');
  }
  function back() {
    reveal.current?.close();
    set('ready');
  }
  function reset(limit: number) {
    setGame(fresh(limit));
    log([]);
    force(-1);
    dialog.current?.close();
  }
  function menu(name: typeof panel) {
    show(name);
    dialog.current?.showModal();
  }
  const styles = {
    '--cabinet': 'url("' + art.cabinet + '")',
    '--tone': colors[result?.level ?? 0],
  } as CSSProperties;
  return (
    <section
      style={styles}
      className={'mmx ' + phase}
      aria-label="Malformed Machine simulation"
    >
      <div className="mxstage">
        <div className="mxart">
          <Creature rolling={phase === 'rolling'} />
          <div className="mxglow" />
          <button
            type="button"
            ref={crank}
            className="mxhandle"
            tabIndex={-1}
            disabled={locked}
            aria-label="Turn machine handle"
            onClick={play}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const b = e.currentTarget.getBoundingClientRect();
              const angle = Math.atan2(
                e.clientY - b.y - b.height / 2,
                e.clientX - b.x - b.width / 2,
              );
              e.currentTarget.style.setProperty(
                '--angle',
                angle + 0.45 + 'rad',
              );
            }}
            onLostPointerCapture={() =>
              crank.current?.style.removeProperty('--angle')
            }
          >
            <i />
          </button>
          <div className="mxhatch">
            <i className="mxball" />
          </div>
        </div>
        <div className="mxintro">
          <div className="mxlock">◈　ADMIN PREVIEW　 /　 MODEL B</div>
          <h1>
            Malformed <span>Machine</span>
          </h1>
        </div>
        <div className="mxconsole">
          <div className="mxstats">
            <div>
              <small>Demo balance</small>
              {money(g.balance)}
            </div>
            <div>
              <small>Monthly plays</small>
              {g.left} / {g.limit}
            </div>
            <div className="mxstock">
              <div>
                {colors.map((c) => (
                  <i
                    key={c}
                    className="mxball"
                    style={{ '--tone': c } as CSSProperties}
                  />
                ))}
              </div>
              {g.stock.length} Squig{g.stock.length === 1 ? '' : 's'} left
            </div>
          </div>
          <button
            type="button"
            className="mxcta"
            disabled={locked}
            onClick={play}
          >
            {phase === 'rolling'
              ? 'Hold on…'
              : g.free
                ? 'Free respin'
                : !g.left
                  ? 'No plays left'
                  : g.balance < fee
                    ? 'Low demo balance'
                    : 'Turn crank · ' + money(fee)}
          </button>
          <div className="mxnote" aria-live="polite">
            {forced >= 0
              ? 'Next test · ' + label(forced, g)
              : !g.left && !g.free
                ? 'Start a new month in Admin controls'
                : g.free
                  ? 'No charge · No monthly play used'
                  : 'Lowest prize is 5,000 $CHARM'}
          </div>
          <div className="mxlinks">
            <button
              disabled={phase !== 'ready'}
              onClick={() => menu('Model B · Prizes & odds')}
            >
              Prizes & odds
            </button>
            <button
              disabled={phase !== 'ready'}
              onClick={() => menu('Demo history')}
            >
              History
            </button>
            <button
              disabled={phase !== 'ready'}
              onClick={() => menu('Admin controls')}
            >
              Admin controls
            </button>
          </div>
          <p className="mxhint">Simulation only · Refresh to reset</p>
        </div>
      </div>
      <dialog className="mxpanel" ref={dialog} aria-label={panel}>
        <button
          className="mxclose"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        <h2>{panel}</h2>
        {panel === 'Admin controls' ? (
          <>
            <label>
              Force next result
              <select value={forced} onChange={(e) => force(+e.target.value)}>
                <option value={-1}>Random · Model B</option>
                {prizes.map((p, i) => (
                  <option key={i} value={i}>
                    {levels[p.level]} · {label(i, g)}
                  </option>
                ))}
              </select>
            </label>
            <button className="mxcta" onClick={() => dialog.current?.close()}>
              Return to machine
            </button>
            <hr />
            <label>
              Start a fresh demo month
              <select value={g.limit} onChange={(e) => reset(+e.target.value)}>
                {tiers.map((t, i) => (
                  <option key={t} value={i + 1}>
                    {t} Squigs · {i + 1} {i ? 'plays' : 'play'}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Changing tier or resetting restores the demo balance, plays and
              four prizes. It clears history and pending respins.
            </p>
            <button className="mxreset" onClick={() => reset(g.limit)}>
              Reset demo month
            </button>
          </>
        ) : panel === 'Demo history' ? (
          <>
            {!history.length && (
              <p>Turn the crank to try your first demo play.</p>
            )}
            {history.map((r, i) => (
              <div key={i} className="mxline">
                <div>
                  {r.title}
                  <small>
                    {r.cost ? 'Paid · ' + money(r.cost) : 'Free respin'}
                  </small>
                </div>
                <b>{money(r.next.balance)}</b>
              </div>
            ))}
          </>
        ) : (
          <>
            <p>
              Each paid turn costs 15,000 $CHARM. A 5,000 result loses 10,000.
              Free respins use no plays. Odds apply to each turn, including
              respins.
            </p>
            {prizes.map((p, i) => (
              <div className="mxline" key={i}>
                <div>
                  <small style={{ color: colors[p.level] }}>
                    {levels[p.level]}
                  </small>
                  {label(i, g)}
                </div>
                <b>{p.weight / 10}%</b>
              </div>
            ))}
            <p>
              Rare prizes left {available(g, 2).length}/3 · Legendary{' '}
              {available(g, 3).length}/1. Empty pools pay 100K and 250K
              respectively. Capsule tiers are separate from Squig rarity.
            </p>
          </>
        )}
      </dialog>
      <dialog
        className="mxreveal"
        ref={reveal}
        aria-label="Demo prize"
        onCancel={(e) => {
          e.preventDefault();
          if (phase === 'open') back();
          else open();
        }}
      >
        {result && (
          <div key={history.length} className={'mxshow rank' + result.level}>
            <small>ADMIN PREVIEW · {levels[result.level]} capsule</small>
            <h2>
              {phase === 'drop'
                ? 'It’s ' +
                  (result.level === 1 ? 'an ' : 'a ') +
                  levels[result.level] +
                  '!'
                : result.token
                  ? 'Holy fkn Ugly!'
                  : result.next.free
                    ? 'Again?!'
                    : result.level === 3
                      ? 'Machine overload!'
                      : result.value === 5000
                        ? 'Ouch.'
                        : 'Crank complete!'}
            </h2>
            {phase === 'drop' ? (
              <button
                className="mxorb"
                aria-label="Open capsule"
                onClick={open}
              >
                <i className="mxball" />
              </button>
            ) : (
              <div className="mxprize" aria-live="polite">
                <div className="mxparticles" aria-hidden="true">
                  {Array.from(
                    { length: result.level === 3 ? 32 : 14 },
                    (_, i) => (
                      <i
                        key={i}
                        style={
                          {
                            '--dir': i * 137 + 'deg',
                            '--reach': 85 + (i % 6) * 25 + 'px',
                            '--delay': (i % 5) * 40 + 'ms',
                          } as CSSProperties
                        }
                      />
                    ),
                  )}
                </div>
                <div aria-hidden="true" className="mxburst">
                  <i className="mxball" />
                  <i className="mxball" />
                </div>
                {result.token && (
                  <div
                    role="img"
                    aria-label={result.title}
                    className="mxcard"
                    style={{
                      backgroundImage: 'url(' + art[result.token] + ')',
                    }}
                  />
                )}
                <strong>{result.title}</strong>
                <p>
                  {result.token
                    ? 'Demo prize · No transfer'
                    : result.next.free
                      ? 'Your next turn is free'
                      : 'Net ' +
                        (result.value > result.cost ? '+' : '') +
                        money(result.value - result.cost)}
                </p>
              </div>
            )}
            <div>
              {money(g.balance)}　·　{g.left}/{g.limit} plays left
            </div>
            <button className="mxcta" onClick={phase === 'drop' ? open : back}>
              {phase === 'drop' ? 'Tap to open' : 'Back to machine'}
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}
