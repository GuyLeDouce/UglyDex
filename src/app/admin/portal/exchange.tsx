'use client';
import { useState, useEffect } from 'react';
import { Artwork } from '@/components/artwork';
import { SQUIG_ART_CID } from '@/domain/assets';
import {
  evaluateSet,
  tokenTraits,
  type DexToken as T,
  type SetDefinition,
} from '@/domain/dex';
import { permits, tiers } from './rules';
import s from './portal.module.css';

function art(t: T) {
  return (
    <Artwork
      key={t.tokenId}
      src={'ipfs://' + SQUIG_ART_CID + '/' + t.tokenId}
      alt={'Squig #' + t.tokenId}
      sizes="(max-width:600px) 36vw, 210px"
    />
  );
}
function label(t: T) {
  return (t.og ? 'OG · ' : '') + t.rarityTier;
}
function keys(tokens: T[]) {
  return new Set(tokens.flatMap((t) => tokenTraits(t).map((v) => v.key)));
}
export default function Exchange({
  initial,
  stock,
  sets,
}: {
  initial: T[];
  stock: T[];
  sets: SetDefinition[];
}) {
  const [log, record] = useState<{ out: T; into: T }[]>([]);
  const [pick, select] = useState(stock[0]);
  const [offer, give] = useState<T>();
  const [phase, set] = useState<'idle' | 'travel' | 'landed'>('idle');
  const [query, search] = useState('');
  const [tier, filter] = useState('');
  const [tab, open] = useState('Wanderers');
  const busy = phase === 'travel';
  useEffect(() => {
    if (!busy) return;
    const id = setTimeout(
      () => set('landed'),
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 100 : 2700,
    );
    return () => clearTimeout(id);
  }, [busy]);
  const hand = log.reduce(
    (a, l) => a.map((t) => (t === l.out ? l.into : t)),
    initial,
  );
  const vault = log.reduce(
    (a, l) => a.map((t) => (t === l.into ? l.out : t)),
    stock,
  );
  const eligible = hand.filter((t) => permits(t, pick));
  const out = offer && eligible.includes(offer) ? offer : eligible[0];
  const past = Array.from(new Set([...initial, ...log.map((l) => l.into)]));
  const discovered = keys(past);
  const fresh = (t: T) => tokenTraits(t).filter((v) => !discovered.has(v.key));
  const after = hand.map((t) => (t === out ? pick : t));
  const kept = keys(after);
  const changes = out
    ? sets
        .flatMap((d) => {
          const current = d.mode === 'CURRENT_HOLDING';
          const a = evaluateSet(d, current ? hand : past);
          const b = evaluateSet(
            d,
            current ? after : Array.from(new Set([...past, pick])),
          );
          return a.progress === b.progress
            ? []
            : [
                {
                  name: d.name,
                  key: d.key,
                  current,
                  a: a.progress,
                  b: b.progress,
                  max: b.required,
                },
              ];
        })
        .sort(
          (x, y) =>
            Number(y.current) - Number(x.current) ||
            Number(y.b === y.max) - Number(x.b === x.max),
        )
    : [];
  const landed = phase === 'landed';
  function finish() {
    record([...log, { out, into: pick }]);
    select(out);
    give(undefined);
    set('idle');
    open('Sanctuary ledger');
    search('');
    filter('');
  }
  const list = tab === 'Wanderers' ? vault : eligible;
  return (
    <section className={s.shell}>
      <header>
        <div>
          <small>UGLY LABS　 /　 ADMIN SIMULATION</small>
          <h1>The Portal Exchange</h1>
        </div>
        <span>Sample collection · No signatures or charges</span>
      </header>
      <div id="crossing" className={s.stage} data-phase={phase}>
        <div className={s.gate} aria-hidden>
          <i />
          <i />
          <i />
        </div>
        {[out, pick].map((t, i) => (
          <button
            key={i}
            className={s.card}
            disabled={phase !== 'idle'}
            onClick={() => {
              open(i ? 'Wanderers' : 'Departures');
              search('');
              filter('');
              document
                .getElementById('dock')
                ?.scrollIntoView({ block: 'nearest' });
            }}
          >
            <small>{i ? 'ARRIVAL' : 'DEPARTURE'} ↘</small>
            {t ? (
              <>
                {art(t)}
                <strong>#{t.tokenId}</strong>
                <span>{label(t)}</span>
              </>
            ) : (
              <span>No eligible match</span>
            )}
          </button>
        ))}
      </div>
      <div className={s.action} aria-live="polite">
        {landed ? (
          <>
            <h2>#{pick.tokenId} made it through.</h2>
            <p>
              #{out.tokenId} joins the Wanderers. {fresh(pick).length} new
              discoveries in your sample collection.
            </p>
            <button onClick={finish}>Seal entry & view ledger →</button>
          </>
        ) : (
          <>
            <button
              disabled={busy || !out}
              onClick={() => {
                if (out && permits(out, pick)) set('travel');
              }}
            >
              {busy
                ? 'Crossing the void…'
                : out
                  ? 'Simulate exchange ⇄'
                  : 'Choose another Wanderer'}
            </button>
            <p>Proposed toll · 0.0005 ETH + gas　/　Demo cost · 0 ETH</p>
          </>
        )}
      </div>
      <div className={s.readout}>
        <div>
          <small>DISCOVERIES　+{fresh(pick).length}</small>
          <p>
            {fresh(pick)
              .map((v) => v.value)
              .join(' · ') || 'All traits already recorded'}
          </p>
        </div>
        <div>
          <small>LEAVING CURRENT HOLDINGS</small>
          <p>
            {(out &&
              tokenTraits(out)
                .filter((v) => !kept.has(v.key))
                .map((v) => v.value)
                .join(' · ')) ||
              'None'}{' '}
          </p>
          Discovery history stays intact.
        </div>
        <details>
          <summary>Set changes ({changes.length})</summary>
          {changes.length
            ? changes.map((d) => (
                <p key={d.key}>
                  {d.current ? 'Held' : 'History'} · {d.name} · {d.a} → {d.b}/
                  {d.max}
                </p>
              ))
            : 'No progress changes'}
        </details>
      </div>
      <fieldset id="dock" disabled={phase !== 'idle'}>
        <div className={s.row}>
          {['Wanderers', 'Departures', 'Sanctuary ledger'].map((name) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                open(name);
                search('');
                filter('');
              }}
            >
              {name} ·{' '}
              {name === 'Wanderers'
                ? vault.length
                : name === 'Departures'
                  ? eligible.length
                  : log.length}
            </button>
          ))}
        </div>
        {tab === 'Sanctuary ledger' ? (
          <>
            <p>Private rehearsal history · Clears on reload</p>
            {!log.length && <p>No crossings yet.</p>}
            {log
              .map(({ out, into }, i) => (
                <div className={s.entry} key={i}>
                  {art(out)} Voyage {i + 1} · Sent #{out.tokenId} → Received #
                  {into.tokenId} {art(into)}
                </div>
              ))
              .reverse()}
            <button
              onClick={() => {
                record([]);
                give(undefined);
                select(stock[0]);
                open('Wanderers');
              }}
            >
              Reset rehearsal
            </button>
          </>
        ) : (
          <>
            <p>
              {tab === 'Wanderers'
                ? 'Choose an arrival, then select your departure.'
                : 'Showing eligible departures from your sample collection.'}{' '}
              Offer equal or higher rarity within the same OG status.
              Legendaries excluded.
            </p>
            <div className={s.row}>
              <input
                aria-label="Search by token or trait"
                placeholder="Token ID or trait…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Rarity"
                value={tier}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All rarities</option>
                {tiers.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className={s.grid}>
              {list
                .filter(
                  (t) =>
                    (!tier || tier === t.rarityTier) &&
                    ('#' + t.tokenId + ' ' + Object.values(t.traits).join(' '))
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                )
                .map((t) => (
                  <button
                    key={t.tokenId}
                    aria-pressed={t === pick || t === out}
                    onClick={() => {
                      if (tab === 'Wanderers') {
                        select(t);
                        give(undefined);
                      } else give(t);
                      document.getElementById('crossing')?.scrollIntoView();
                    }}
                  >
                    {art(t)}
                    <strong>#{t.tokenId}</strong> {label(t)}
                    {fresh(t).length > 0 && (
                      <small>+{fresh(t).length} traits</small>
                    )}
                  </button>
                ))}
            </div>
          </>
        )}
      </fieldset>
    </section>
  );
}
