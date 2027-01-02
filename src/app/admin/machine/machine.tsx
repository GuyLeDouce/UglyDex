'use client';
import { Medal, Collect, type Progress } from './collect';
import { percent } from './prizes';
import { Portal, useMachineSound } from './effects';
import { Creature } from './creature';
import { Exchange } from './exchange';
import { Shop } from './shop';
import { Cabinet } from './cabinet';
import { Dashboard } from './dashboard';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  fresh,
  freeTurns,
  meter,
  migrateV491,
  replay,
  creditIncome,
  spin,
  tiers,
  money,
  label,
  levels,
  fees,
  odds,
  block,
  offers,
  summary,
  costs,
  packages,
  classic,
  migrateV42,
  upgradeLedger,
  type Upgrade,
  boostLength,
  migrateV4,
  convert,
  request,
  order,
  migrateV43,
  migrateV45,
  migrateV46,
  migrateV47,
  migrateV48,
  welcome,
  boost,
  threshold,
  pool,
  maxCap,
  setCap,
  redeem,
  names,
  advance,
  type Game,
  type Mode,
} from './demo';
import './machine.css';
import './collection.css';
import './exchange.css';
const colors = ['#d5d7ed', '#45f48d', '#42baff', '#ffc73a'];
import './upgrades.css';
import './reloaded.css';
import './inflated.css';
import './week-card.css';
import { WeekCard, TweetGallery } from './week-card';
import { collectorComplete, creditShare, scoreFor } from './weekly';
import { Shell, Ribbon } from './shell';
const schema = 10;
function start(id: number, incomeOnly = false) {
  const d = fresh();
  if (incomeOnly) {
    for (const p of d.players) p.balance = 0;
    creditIncome(d);
  }
  welcome(d, id);
  return d;
}
const demoKey = (version: number) => 'uglydex:machine:v4:demo:' + version;
const key = demoKey(schema);
const panels = [
  'Prizes & odds',
  'History',
  'Cabinet',
  'Modification Shop',
  'Admin controls',

  'Economy',
] as const;
export default function Machine({ art }: { art: Record<string, string> }) {
  const [gallery, setGallery] = useState(false);
  const [card, setCard] = useState(false);
  const [dip, setDip] = useState(false);
  const [vault, setVault] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [game, update] = useState(() => start(39));
  const [ready, init] = useState(false);
  const [saved, persist] = useState(true);
  const [id, choose] = useState(39);
  const [upgrade, select] = useState<Upgrade>(classic);
  const [charm, setCharm] = useState(false);
  const [forced, force] = useState(-1);
  const [phase, set] = useState<'ready' | 'rolling' | 'drop' | 'open'>('ready');
  const [panel, show] = useState<(typeof panels)[number]>('Admin controls');
  const dialog = useRef<HTMLDialogElement>(null);
  const reveal = useRef<HTMLDialogElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const crank = useRef<HTMLButtonElement>(null);

  // Commit immediately so reload cannot reroll. Hide the changes until opening.
  const [before, remember] = useState<Game['players'][number] | null>(null);
  const g = before ?? game.players[id],
    mode: Mode = charm ? 1 : 0;
  const fx = useMachineSound(art, g.equipped.includes(1));
  const {
    weekly: weekLeft,
    total: free,
    tier: bank,
  } = freeTurns(g, mode, upgrade);
  const canChoose =
    !charm && !weekLeft && (!g.bonus[0] || g.tierSpins.some(Boolean));
  const weekly = weekLeft > 0;
  const target = threshold(g);
  const nextTier = [6, 16, 31, 51, 101][g.limit - 1];
  const tier = canChoose ? upgrade : classic;
  const stars = meter(g, mode, tier);
  const table = odds(g, mode, tier),
    cost = charm ? fees[1] : costs[tier],
    info = summary(table, cost),
    result = game.players[id].history[0];
  const reason = before ? '' : block(game, id, mode, tier);
  const completed = !charm && collectorComplete(g);
  const locked = !ready || phase !== 'ready' || !!reason;
  const toggleSound = (
    <button className="mxmute" aria-pressed={!fx.muted} onClick={fx.toggle}>
      {fx.muted ? 'Sound off' : 'Sound on'}
    </button>
  );
  useEffect(() => {
    const task = window.setTimeout(() => {
      try {
        let version = schema;
        let data = sessionStorage.getItem(key);
        while (data === null && version > 1)
          data = sessionStorage.getItem(demoKey(--version));
        if (data) {
          const state = JSON.parse(data);
          if (
            state.game?.players?.[state.id] &&
            state.game.players.length === 40
          ) {
            const restored = state.game;
            if (version === 1) migrateV4(restored);
            if (version <= 2) upgradeLedger(restored);
            if (version === 3) migrateV42(restored);
            if (version <= 4) migrateV43(restored);
            if (version <= 5) migrateV45(restored);
            if (version <= 6) migrateV46(restored);
            if (version <= 7) migrateV47(restored);
            if (version <= 8) migrateV48(restored);
            if (version <= 9) migrateV491(restored);
            welcome(restored, state.id);
            update(restored);
            if (
              state.progress &&
              state.game.players[state.id].history[0]?.bundle
            ) {
              setProgress(state.progress);
              set(state.progress.opened ? 'open' : 'drop');
              reveal.current?.showModal();
            }
            choose(state.id);
            setCharm(state.charm);
          }
        }
      } catch {
        persist(false);
      }
      init(true);
    }, 0);
    return () => {
      clearTimeout(task);
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ game, id, charm, progress }),
      );
    } catch {
      window.setTimeout(() => persist(false), 0);
    }
  }, [game, id, charm, ready, progress]);
  function change(fn: (draft: Game) => void) {
    const draft = structuredClone(game);
    fn(draft);
    select(classic);
    update(draft);
    force(-1);
  }
  function save(next: Progress | null, draft = game) {
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({ game: draft, id, charm, progress: next }),
      );
    } catch {
      persist(false);
    }
    setProgress(next);
  }
  const [switchTo, setSwitchTo] = useState<Upgrade>();
  const next = replay(game, id, mode, switchTo);
  const choices =
    !mode && result?.bundle && result.cost > 0
      ? order.map((i) => replay(game, id, mode, i))
      : [];

  function play(repeat = false) {
    if (repeat ? !next.label : locked) return;
    const draft = structuredClone(game);
    const r = spin(
      draft,
      id,
      mode,
      repeat ? -1 : forced,
      repeat ? next.risk : tier,
    );
    if (!r) return;
    setSwitchTo(undefined);
    if (repeat) {
      reveal.current?.close();
      select(next.risk);
    }
    save({ opened: false, picked: [] }, draft);
    remember(g);
    update(draft);
    force(-1);
    fx.sound('crank');
    set('rolling');
    timer.current = window.setTimeout(
      () => {
        set('drop');
        reveal.current?.showModal();
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 2440,
    );
  }
  function exchange(b: number, cash: boolean) {
    if (phase !== 'ready') return;
    const draft = structuredClone(game);
    if (!(cash ? convert : redeem)(draft, id, b)) return;
    remember(g);
    update(draft);
    force(-1);
    dialog.current?.close();
    set('drop');
    fx.sound('crank');
    reveal.current?.showModal();
  }
  function open() {
    if (phase !== 'drop') return;
    if (progress) {
      fx.arm();
      save({ ...progress, opened: true });
    }
    fx.sound(
      result.level === 3 ? 'legend' : result.level === 2 ? 'rare' : 'pop',
    );
    remember(null);
    set('open');
  }
  function back() {
    setSwitchTo(undefined);
    save(null);
    select(next.risk);
    fx.stop();
    reveal.current?.close();
    set('ready');
  }
  function menu(name: typeof panel) {
    show(name);
    if (!dialog.current?.open) dialog.current?.showModal();
    else dialog.current.scrollTop = 0;
  }
  const styles = {
    '--tone': colors[result?.level ?? 0],
  } as CSSProperties;
  return (
    <section
      data-finish={g.style}
      data-mod={g.equipped.join(' ')}
      style={styles}
      className={'mmx reload ' + phase + (tier === 3 ? ' extreme' : '')}
      aria-label="Malformed Machine simulation"
    >
      {vault ? (
        <Exchange
          game={game}
          id={id}
          art={art}
          initialDip={dip}
          change={change}
          claim={exchange}
          queue={(b) => change((d) => request(d, id, b))}
          exit={() => {
            setVault(false);
            setDip(false);
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        <div className="mxstage">
          <div className="sqScene">
            <h1
              className="sqTitle"
              style={{ backgroundImage: 'url("' + art['machine-title'] + '")' }}
            >
              <span>Malformed Machine</span>
            </h1>
            <div className="sqStage">
              <div className="sqBurst" aria-hidden="true" />
              <div className="sqCrew" aria-hidden="true">
                <i />
                <i />
              </div>
              <div className="mxart">
                <Shell />
                {g.equipped.includes(5) && (
                  <span
                    className="customFace"
                    role="img"
                    aria-label={'Squig #' + g.portrait}
                    style={{ backgroundImage: 'url(' + art[g.portrait] + ')' }}
                  />
                )}
                <Creature rolling={phase === 'rolling'} />
                <div className="mxglow" />
                <button
                  type="button"
                  ref={crank}
                  className="mxhandle"
                  tabIndex={-1}
                  disabled={locked}
                  aria-label="Turn machine handle"
                  onClick={() => play()}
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
            </div>
          </div>
          <div className="mxconsole">
            <div className="sqMast">
              <div
                className="sqBrand"
                role="img"
                aria-label="Squigs Reloaded"
              />
              <div className="mxlock">
                Admin preview · V4.12
                <br />
                {charm ? '$CHARM ONLY' : 'Collector'}
              </div>
            </div>
            <div className="mxmodes">
              {['Collector', '$CHARM ONLY'].map((name, i) => (
                <button
                  key={name}
                  disabled={phase !== 'ready'}
                  aria-pressed={charm === !!i}
                  onClick={() => {
                    if (charm !== !!i) {
                      force(-1);
                      select(classic);
                      setCharm(!!i);
                    }
                  }}
                >
                  {name}
                </button>
              ))}
              {toggleSound}
            </div>
            {canChoose && (
              <>
                <div className="mxrisk" aria-live="polite">
                  <b>
                    {free
                      ? bank === undefined
                        ? 'Regular free spin'
                        : packages[tier] + ' free spin'
                      : packages[tier] + ' risk'}
                  </b>
                  {free ? (
                    <span>{free} left · No fee</span>
                  ) : (
                    <span>
                      {tier === 3
                        ? 'Guaranteed ◉ · Max loss '
                        : info.loss + '% loss · Up to '}
                      −{info.maxLoss.toLocaleString('en-US')}
                    </span>
                  )}
                </div>
                <div
                  role="group"
                  aria-label="Collector risk and banked spins"
                  className="mxoffers"
                >
                  {order.map((i) => {
                    const name = packages[i];
                    const price = costs[i],
                      saved = g.tierSpins[i];
                    return (
                      <button
                        key={name}
                        disabled={
                          phase !== 'ready' || (i === 3 && g.extremeUsed)
                        }
                        aria-pressed={tier === i}
                        onClick={() => {
                          select(i as Upgrade);
                          force(-1);
                        }}
                      >
                        {name}
                        <b>
                          {saved
                            ? saved + ' free'
                            : g.bonus[0]
                              ? 'Regular'
                              : price.toLocaleString('en-US')}
                        </b>
                        <small>
                          {i === 3 && g.extremeUsed ? 'Used · ' : ''}
                          {g.tierTickets[i]}/3 ★
                        </small>
                      </button>
                    );
                  })}
                </div>
                {tier === 3 && !free && (
                  <div className="mxexclusive">
                    {info.rare}% Rare · {info.legendary}% Legendary · 1/week
                  </div>
                )}
              </>
            )}
            <div className="spinActions">
              {!completed && (
                <button
                  className="mxcta spinPlay"
                  disabled={locked}
                  onClick={() => play()}
                >
                  {phase === 'rolling'
                    ? 'Spinning…'
                    : reason || (
                        <>
                          <span className="spinVerb">
                            <i aria-hidden="true" />
                            {free ? 'Play free spin' : 'Play now'}
                          </span>
                          <small>
                            {free
                              ? (bank === undefined
                                  ? ''
                                  : packages[bank] + ' · ') +
                                free +
                                ' left'
                              : money(cost) + ' per spin'}
                          </small>
                        </>
                      )}
                </button>
              )}
              <button
                className="weeklyButton"
                disabled={!ready || phase !== 'ready'}
                onClick={() => setCard(true)}
              >
                <span aria-hidden="true">🏆</span> View weekly winnings
              </button>
            </div>
            {!charm && (
              <div className="mxchance">
                {bank !== undefined
                  ? packages[bank] + ' free'
                  : tier === 3 && !free
                    ? 'Extreme'
                    : free
                      ? weekly
                        ? g.weeklyFree
                          ? 'Weekly gift'
                          : 'Weekly free'
                        : 'Free spin'
                      : g.used < boostLength
                        ? 'First Three Boost'
                        : 'Standard'}{' '}
                · {!free && tier !== 3 ? info.win + '% win · ' : ''}
                {info.symbol}% SQUIG · {info.free}% FREE · {info.max / 1000}K
                max
              </div>
            )}
            {!charm && (
              <div className="v47track">
                <span>
                  {target === 1
                    ? 'First Two · ' + g.earned + '/2'
                    : g.earned +
                      ' earned · ' +
                      g.dry +
                      '/' +
                      target +
                      ' dry weeks'}
                </span>
                <span>
                  {g.hit
                    ? 'SQUIG drop this week'
                    : g.dry + 1 >= target
                      ? g.weeklyFree
                        ? 'Play for a symbol at week end'
                        : 'No drop? +1 at week’s end'
                      : 'Missed weeks pause progress'}
                </span>
              </div>
            )}
            <div className="mxstats">
              <div>
                <small>Demo balance</small>
                <i className="sqCoin" aria-hidden="true" />
                {money(g.balance)}
              </div>
              <div>
                <small>{charm ? 'Play limit' : 'Paid plays left'}</small>
                {charm ? 'Unlimited' : g.limit - g.used + ' / ' + g.limit}
              </div>
              <div className="v4progress">
                <div>
                  <span>
                    {charm ? '' : free ? 'Regular ' : packages[tier] + ' '}FREE
                  </span>
                  <div className="v4dots">
                    {[0, 1, 2].map((i) => (
                      <i key={i} className={i < stars ? 'lit' : ''}>
                        <Medal kind="free" />
                      </i>
                    ))}
                  </div>
                  <small>
                    {stars}/3 · +5 {tier === 3 && !free ? 'High ' : ''}spins
                  </small>
                </div>
                {charm ? (
                  <div>
                    <span>Free spins</span>
                    <b>{free}</b>
                    <small>$CHARM only</small>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setVault(true);
                      window.scrollTo(0, 0);
                    }}
                    disabled={phase !== 'ready'}
                  >
                    <span>SQUIG × {g.symbols}</span>
                    <div className="v4dots">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <i key={i} className={i < g.symbols ? 'lit' : ''}>
                          <Medal kind="squig" />
                        </i>
                      ))}
                    </div>
                    <small>Exchange →</small>
                  </button>
                )}
              </div>
            </div>
            <div className="mxnote" aria-live="polite">
              {!charm && g.score?.shared && !completed && (
                <div>Shared by UglyBot · Bonus spin credited</div>
              )}
              {completed && phase === 'ready'
                ? 'Week ' + game.week + ' complete · All Collector spins played'
                : forced >= 0
                  ? 'Next test · ' + label(table[forced], g.firstHit)
                  : charm
                    ? 'No weekly cap · No SQUIG symbols'
                    : g.turns === 0 && g.welcomed
                      ? 'Welcome · +500 $CHARM & 5 banked spins'
                      : weekly
                        ? weekLeft + ' weekly · ' + g.bonus[0] + ' banked'
                        : bank !== undefined
                          ? 'Standard ' +
                            packages[bank] +
                            ' prizes · Stars earn regular spins'
                          : tier === 3 && !free
                            ? 'Extreme Jackpot · ' + money(info.max)
                            : g.firstHit
                              ? 'First single hit · +1 symbol'
                              : tier !== classic
                                ? 'Replay keeps this tier · Switch after collecting'
                                : 'Crack the capsule · Collect each prize'}
            </div>
            <div className="m49nav">
              <button
                disabled={!ready || phase !== 'ready'}
                onClick={() => {
                  setDip(true);
                  setVault(true);
                  window.scrollTo(0, 0);
                }}
              >
                <i className="sqDip" aria-hidden="true" /> Lucky Dip
                <small>
                  {game.stats.closed
                    ? 'View result'
                    : game.stats.entries.includes(id)
                      ? 'Entered'
                      : '30K · Winner pays'}
                </small>
              </button>
              <button
                disabled={!ready || phase !== 'ready'}
                onClick={() => menu('Modification Shop')}
              >
                <i className="sqMods" aria-hidden="true" /> Modification Shop
                <small>{g.equipped.length + ' equipped'}</small>
              </button>
            </div>
            {!charm && (
              <p className="m49tier">
                {g.holding} held · +{boost(g)}% paid cash ·{' '}
                {nextTier ? nextTier - g.holding + ' to next tier' : 'Top tier'}
                <br />
                Excludes jackpots · {Math.max(0, 5 - g.symbols) || 'Ready'}{' '}
                {g.symbols < 5 ? 'to first vault tier' : 'for vault'}
              </p>
            )}
            <div className="mxlinks">
              {panels
                .filter((n) => n !== 'Modification Shop')
                .map((n) => (
                  <button
                    key={n}
                    disabled={!ready || phase !== 'ready'}
                    onClick={() => menu(n)}
                  >
                    {n}
                  </button>
                ))}
            </div>
            <p className="mxhint">
              Demo {id + 1} · Week {game.week} ·{' '}
              {saved ? 'This tab only' : 'Storage unavailable · Refresh resets'}
            </p>
          </div>
        </div>
      )}
      <dialog
        className={'mxpanel ' + (panel === 'Economy' ? 'v4wide' : '')}
        ref={dialog}
        aria-label={panel}
      >
        <button
          className="mxclose"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        <div className="sqBanner" data-page={panel}>
          <Ribbon />
          <i aria-hidden="true" />
          <h2>{panel === 'Economy' ? 'Admin economy' : panel}</h2>
        </div>
        {panel === 'Economy' ? (
          <Dashboard game={game} change={change} />
        ) : panel === 'Modification Shop' ? (
          <Shop game={game} id={id} change={change} art={art} pool={pool} />
        ) : panel === 'Cabinet' ? (
          <Cabinet game={game} id={id} change={change} art={art} />
        ) : panel === 'Admin controls' ? (
          <>
            <button className="v4action" onClick={() => setGallery(true)}>
              Preview all 21 tweets &amp; cards
            </button>
            <label>
              Force next result
              <select value={forced} onChange={(e) => force(+e.target.value)}>
                <option value={-1}>Random · {names[mode]}</option>
                {table.map((p, i) => (
                  <option key={i} value={i}>
                    {levels[p.level]} · {label(p, g.firstHit)}
                  </option>
                ))}
              </select>
            </label>
            <button className="mxcta" onClick={() => dialog.current?.close()}>
              Return to machine
            </button>
            <hr />
            <label>
              Demo collector · {g.symbols} SQUIG symbols
              <select
                value={id}
                onChange={(e) => {
                  select(classic);
                  const newId = +e.target.value;
                  change((d) => {
                    welcome(d, newId);
                  });
                  choose(newId);
                  force(-1);
                }}
              >
                {game.players.map((p, i) => (
                  <option key={i} value={i}>
                    #{i + 1} · {tiers[p.limit - 1]} Squigs · {p.limit} paid{' '}
                    {p.limit === 1 ? 'spin' : 'spins'} + {p.limit + 2} free ·{' '}
                    {p.founder ? 'Founder' : 'New'}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Every collector starts at zero SQUIG symbols. Changing profiles
              keeps their progress.
            </p>
            <button
              className="v4action"
              disabled={g.balance >= 500000}
              onClick={() =>
                change((d) => {
                  const p = d.players[id];
                  d.stats.funding += 500000 - p.balance;
                  p.balance = 500000;
                })
              }
            >
              Fund demo balance to 500K
            </button>
            <p>
              Test high balances and shop items. Logged as external demo income.
            </p>
            <label>
              Weekly Squig cap · {game.stats.redeemed} redeemed
              <select
                aria-label="Weekly Squig cap"
                value={game.cap}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  change((d) => setCap(d, n));
                }}
              >
                {Array.from({ length: maxCap + 1 }, (_, n) => (
                  <option key={n} value={n} disabled={n < game.stats.redeemed}>
                    {n === 0
                      ? '0 · Pause redemptions'
                      : n === 4
                        ? '4 · Default'
                        : n}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Shared by all 40 profiles in this tab. Applies now and carries
              over. You can’t lower it below this week’s redemptions.
            </p>
            <button className="v4action" onClick={() => menu('Economy')}>
              Economic dashboard
            </button>
            <button className="v4action" onClick={() => change(advance)}>
              Advance to week {game.week + 1}
            </button>
            <p>
              Weeks advance manually in this simulation. Each new week renews
              the gift, paid turns, Extreme eligibility and redemption slots. A
              full reset clears all 40 profiles and restores the starting
              inventory.
            </p>
            <button
              className="mxreset"
              onClick={() => {
                if (
                  window.confirm(
                    'Reset all simulated collectors, stock and history in this tab?',
                  )
                ) {
                  select(classic);
                  update(start(id));
                  force(-1);
                  dialog.current?.close();
                }
              }}
            >
              Reset entire simulation
            </button>
            <button
              className="v4action"
              onClick={() => {
                if (
                  !window.confirm(
                    'Replace this tab’s simulation with fresh profiles funded by one week of estimated income plus the welcome reward?',
                  )
                )
                  return;
                const d = start(id, true);
                d.cap = game.cap;
                update(d);
                select(classic);
                force(-1);
                dialog.current?.close();
              }}
            >
              Reset with weekly income only
            </button>
          </>
        ) : panel === 'History' ? (
          <>
            <p>Demo {id + 1} · Last 100 results, both modes</p>
            {!g.history.length && <p>No spins yet.</p>}
            {g.history.map((r, i) => (
              <div key={i} className="mxline">
                <div>
                  {r.title}
                  <small>
                    {r.month !== undefined ? 'M' + r.month : 'W' + r.week} ·{' '}
                    {r.legacyName ??
                      (r.upgrade !== undefined
                        ? packages[r.upgrade]
                        : names[r.mode])}{' '}
                    ·{' '}
                    {['redeem', 'exchange', 'award', 'style', 'dip'].includes(
                      r.kind,
                    )
                      ? r.detail
                      : r.cost
                        ? money(r.cost)
                        : 'Free spin'}
                    {r.bundle ? ' · ' + r.detail : ''}
                    {r.forced ? ' · Test' : ''}
                  </small>
                </div>
                <b>{money(r.balance)}</b>
              </div>
            ))}
          </>
        ) : (
          <>
            <h3>Spin rewards</h3>
            <p>
              {free
                ? bank === undefined
                  ? 'Free spin'
                  : packages[bank] + ' free spin'
                : (charm ? '$CHARM only' : packages[tier]) +
                  ' · ' +
                  money(cost) +
                  ' per paid spin'}
              . One roll awards the complete bundle. Every three FREE symbols
              award five spins. Paid Collector stars stay separate by risk, even
              across weeks. Extreme sets award High spins. Other paid sets match
              their risk. Tier spins use standard prizes without paid boosts.
              Stars earned on free turns award regular free spins. Weekly spins
              play before banked spins. Both can earn more symbols.
            </p>
            <h3>Weekly play</h3>
            <p>
              {charm
                ? 'No weekly cap or SQUIG awards.'
                : 'Each week, up to three paid turns boost SQUIG odds except on Extreme. All SQUIG symbols can be exchanged for $CHARM or redeemed for Squigs. Spin again keeps your paid tier and fee. Switch tiers on the receipt before spinning. Newly earned free spins take priority. Extreme can only be paid once per week. Each tier gets 3–8 weekly free turns that expire at reset. Welcome grants 500 $CHARM and five banked spins once per demo profile. The weekly gift includes at least 100 $CHARM. Regular free spins use separate odds. Win means the payout exceeds the fee.'}
            </p>
            {!charm && (
              <>
                <h3>First Two</h3>
                <p>
                  Play Collector at least once. If no symbol drops, get one at
                  week close until you’ve earned two in total. Then earn one
                  every two dry active weeks until five, then every three.
                  Skipping pauses progress. Spending never resets it. Each extra
                  Squig adds 1% to paid Collector cash, up to 25%, excluding
                  jackpots.
                </p>
              </>
            )}
            <h3>Capsule odds</h3>
            {!charm && !free && (
              <div className="mxline">
                <b>Bundle</b>
                <b>Boost / Standard</b>
              </div>
            )}
            {table.map((p, i) => (
              <div key={i} className="mxline">
                <div>
                  <small className={'sqRarity r' + p.level}>
                    {levels[p.level]}
                  </small>
                  {label(p, g.firstHit)}
                </div>
                <b>
                  {charm || free
                    ? percent(p.weight) + '%'
                    : percent(offers[tier].boosted[i].weight) +
                      '% / ' +
                      percent(offers[tier].standard[i].weight) +
                      '%'}
                </b>
              </div>
            ))}
            <p>
              {!charm &&
                'If your first SQUIG drop is a single outside Extreme, it includes one extra symbol. Extreme costs 30,000 once per week, always awards 1–10 SQUIG symbols and counts toward the weekly limit. '}
              Both modes share the demo balance.
            </p>
          </>
        )}
      </dialog>
      <dialog
        className={
          'mxreveal ' +
          (progress && phase === 'open' ? 'ccOpen ' : '') +
          (result?.level >= 2 ? 'mxepic ' : '') +
          (result?.level === 3 ? 'mxlegend' : '')
        }
        ref={reveal}
        aria-label="Demo prize"
        onCancel={(e) => {
          e.preventDefault();
          if (phase === 'open') back();
          else open();
        }}
      >
        {result?.level >= 2 && <Portal key={phase} gold={result.level === 3} />}
        {toggleSound}
        {phase === 'open' &&
          (g.equipped.includes(7) || g.equipped.includes(6)) && (
            <i aria-hidden="true" className="modBurst" />
          )}
        {result?.bundle && progress && phase === 'open' ? (
          <Collect
            result={{ ...result, bundle: result.bundle }}
            progress={progress}
            save={save}
            back={back}
            visit={() => {
              back();
              setVault(true);
              window.scrollTo(0, 0);
            }}
            again={() => play(true)}
            next={next}
            choices={choices}
            onSwitch={setSwitchTo}
            showRecap={completed ? setCard : undefined}
            sound={fx.pickup}
          />
        ) : (
          result && (
            <div
              key={g.history.length}
              className={'mxshow rank' + result.level}
            >
              <small>ADMIN PREVIEW · {levels[result.level]} capsule</small>
              <h2>
                <Ribbon />
                {phase === 'drop'
                  ? 'It’s ' +
                    (result.level === 1 ? 'an ' : 'a ') +
                    levels[result.level] +
                    '!'
                  : result.kind === 'exchange'
                    ? 'Exchange complete!'
                    : result.token
                      ? 'Holy fkn Ugly!'
                      : (result.symbolCount ?? 0) >= 5
                        ? 'Jackpot!'
                        : result.symbolCount === 3
                          ? 'Triple trouble!'
                          : result.symbolCount === 2
                            ? 'Double trouble!'
                            : result.kind === 'free'
                              ? 'Free symbol!'
                              : result.level === 3
                                ? 'Machine overload!'
                                : result.level === 2
                                  ? 'Portal breach!'
                                  : result.detail.startsWith('Net -')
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
                  {result.symbolCount &&
                  result.symbolCount > 1 &&
                  result.symbolCount <= 3 ? (
                    <div className="mxtriple" aria-hidden="true">
                      {Array.from({ length: result.symbolCount }, (_, i) => (
                        <span key={i} className="v4medal squig">
                          ◉◉◉
                        </span>
                      ))}
                    </div>
                  ) : (
                    result.kind !== 'redeem' && (
                      <div
                        aria-hidden="true"
                        className={
                          'v4medal ' +
                          (result.kind === 'exchange' ? 'cash' : result.kind)
                        }
                      >
                        {result.kind === 'free'
                          ? '★'
                          : result.kind === 'exchange' || result.kind === 'cash'
                            ? '$'
                            : (result.symbolCount ?? 0) >= 5
                              ? '×' + result.symbolCount
                              : '◉◉◉'}
                      </div>
                    )
                  )}
                  <strong>{result.title}</strong>
                  <p>{result.detail}</p>
                </div>
              )}
              <div>
                {progress && phase === 'drop'
                  ? 'Open to reveal'
                  : money(g.balance)}
                {' · '}
                {charm
                  ? 'Unlimited spins'
                  : g.limit - g.used + '/' + g.limit + ' plays left'}
              </div>
              <button
                className="mxcta"
                onClick={phase === 'drop' ? open : back}
              >
                {phase === 'drop'
                  ? 'Tap to open'
                  : vault
                    ? 'Back to exchange'
                    : 'Back to machine'}
              </button>
            </div>
          )
        )}
      </dialog>
      {gallery && (
        <TweetGallery
          title={art['machine-title']}
          close={() => setGallery(false)}
        />
      )}
      {card && (
        <WeekCard
          complete={collectorComplete(g)}
          title={art['machine-title']}
          score={scoreFor(g, game.week)}
          profile={id}
          credit={() => {
            const draft = structuredClone(game);
            if (!creditShare(draft.players[id], draft.week)) return;
            fx.stop();
            reveal.current?.close();
            setSwitchTo(undefined);
            setCard(false);
            save(null, draft);
            update(draft);
            select(classic);
            force(-1);
            set('ready');
          }}
          close={() => setCard(false)}
        />
      )}
    </section>
  );
}
