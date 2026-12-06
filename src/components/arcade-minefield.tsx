'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Artwork } from './artwork';
import { squigArtwork } from '@/domain/assets';
import {
  boardMessage,
  maximumPayout,
  minefieldOdds,
  minefieldPayout,
  minefieldRewards,
  minefieldTiers,
  minefieldSize,
  type MinefieldCommand,
  type MinefieldMode,
  type MinefieldRoundView,
  type MinefieldView,
} from '@/domain/arcade-minefield';

const api = '/api/arcade/minefield';
const tierLabel = (tier: string) => tier[0].toUpperCase() + tier.slice(1);

function quoteRange(quote: [number, number] | null) {
  if (!quote) return '—';
  const [low, high] = quote;
  return low === high
    ? number.format(low)
    : number.format(low) + '–' + number.format(high);
}
const symbols = '/arcade/minefield/discoveries.svg#';
const finds = [
  'crystal',
  'portal',
  'relic',
  'lens',
  'capsule',
  'brass',
  'fossil',
  'cache',
];
const mineArtwork = (
  <Image
    className="mine-hazard-art"
    src="/arcade/minefield/custom-2.webp"
    width={96}
    height={96}
    unoptimized
    alt=""
  />
);
const difficulty: Record<number, string> = {
  3: 'Easy',
  5: 'Medium',
  8: 'Hard',
  10: 'Insane',
};
const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });
const signed = new Intl.NumberFormat('en-CA', {
  maximumFractionDigits: 3,
  signDisplay: 'exceptZero',
});
const time = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Toronto',
});
const labels = {
  ACTIVE: 'Excavating',
  HAZARD: 'Hazard hit',
  CASHED_OUT: 'Secured',
  CLEARED: 'Site cleared',
  LEFT: 'Round ended',
};
type Sound = 'start' | 'dig' | 'hazard' | 'secured' | 'click';

function tone(
  audio: AudioContext,
  frequency: number,
  delay: number,
  duration: number,
  shape: OscillatorType,
  volume: number,
  end = frequency,
) {
  const at = audio.currentTime + delay;
  const voice = audio.createOscillator();
  const level = audio.createGain();
  voice.type = shape;
  voice.frequency.setValueAtTime(frequency, at);
  voice.frequency.exponentialRampToValueAtTime(end, at + duration);
  level.gain.setValueAtTime(0.001, at);
  level.gain.exponentialRampToValueAtTime(volume, at + 0.02);
  level.gain.exponentialRampToValueAtTime(0.001, at + duration);
  voice.connect(level).connect(audio.destination);
  voice.start(at);
  voice.stop(at + duration);
}

function useMineAudio() {
  const audio = useRef<AudioContext | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [settings, setSettings] = useState({ effects: false, music: false });
  // Preferences are read on gesture so audio never starts at hydration.
  const armed = useRef(false);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      if (audio.current) void audio.current.close().catch(() => undefined);
    },
    [],
  );
  function activate() {
    try {
      if (!audio.current) audio.current = new AudioContext();
      void audio.current.resume().catch(() => undefined);
    } catch {
      /* Audio is optional on unsupported devices. */
    }
    return audio.current;
  }
  function music(enabled: boolean) {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (!enabled) return;
    const context = activate();
    if (!context) return;
    const phrase = () => {
      if (document.visibilityState !== 'visible') return;
      [55, 82.4, 65.4, 49].forEach((note, index) =>
        tone(context, note, index * 0.65, 0.58, 'sine', 0.025),
      );
    };
    phrase();
    timer.current = setInterval(phrase, 2700);
  }
  function arm() {
    if (armed.current) return;
    armed.current = true;
    try {
      const saved = localStorage.getItem('ugly-arcade-minefield-audio');
      if (saved) {
        const flags = saved.split(',');
        const preferences = {
          effects: flags[0] === '1',
          music: flags[1] === '1',
        };
        setSettings(preferences);
        music(preferences.music);
        if (preferences.effects) activate();
      }
    } catch {
      /* Private browsing may block storage. */
    }
  }
  function toggle(name: 'effects' | 'music') {
    armed.current = true;
    const next = { ...settings, [name]: !settings[name] };
    setSettings(next);
    if (name === 'music') music(next.music);
    else if (next.effects) {
      const context = activate();
      if (context) tone(context, 420, 0, 0.1, 'triangle', 0.115);
    }
    try {
      localStorage.setItem(
        'ugly-arcade-minefield-audio',
        Number(next.effects) + ',' + Number(next.music),
      );
    } catch {
      /* Optional preference. */
    }
  }
  function play(event: Sound) {
    if (!settings.effects || !audio.current) return;
    const context = audio.current;
    if (event === 'hazard') {
      tone(context, 120, 0, 0.38, 'sawtooth', 0.12, 35);
      tone(context, 185, 0, 0.27, 'triangle', 0.07, 58);
    } else if (event === 'secured') {
      [330, 440, 550, 660].forEach((note, i) =>
        tone(context, note, i * 0.065, 0.26, 'triangle', 0.075),
      );
    } else if (event === 'dig') {
      tone(context, 118, 0, 0.14, 'square', 0.035, 38);
      tone(context, 720, 0.07, 0.19, 'triangle', 0.09, 940);
    } else {
      tone(
        context,
        event === 'start' ? 155 : 330,
        0,
        0.13,
        'triangle',
        0.065,
        270,
      );
    }
  }
  return { settings, toggle, arm, play };
}

export function MinefieldRecords({ view }: { view: MinefieldView }) {
  const stats = view.stats;
  return (
    <section className="mine-records">
      <h2>Excavation records</h2>
      <dl className="mine-stats">
        <div>
          <dt>Rounds</dt>
          <dd>{number.format(stats.played)}</dd>
        </div>
        <div>
          <dt>Secured</dt>
          <dd>{number.format(stats.escapes)}</dd>
        </div>
        <div>
          <dt>Hazards hit</dt>
          <dd>{number.format(stats.hits)}</dd>
        </div>
        <div>
          <dt>Best payout</dt>
          <dd>{number.format(stats.bestMultiplier)}×</dd>
        </div>
        <div>
          <dt>Best dig streak</dt>
          <dd>{number.format(stats.mostSafe)}</dd>
        </div>
        <div>
          <dt>Credits entered</dt>
          <dd>{number.format(stats.entered)}</dd>
        </div>
        <div>
          <dt>Credits returned</dt>
          <dd>{number.format(stats.returned)}</dd>
        </div>
        <div>
          <dt>Net Credits</dt>
          <dd>{signed.format(stats.returned - stats.entered)}</dd>
        </div>
      </dl>
      {view.history.length ? (
        <div
          className="arcade-history"
          tabIndex={0}
          role="region"
          aria-label="Recent Minefield rounds"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Started</th>
                <th scope="col">Hazards</th>
                <th scope="col">Digs</th>
                <th scope="col">Result</th>
                <th scope="col">Bet</th>
                <th scope="col">Gross</th>
                <th scope="col">Multiplier</th>
                <th scope="col">Net</th>
              </tr>
            </thead>
            <tbody>
              {view.history.map((round) => (
                <tr key={round.id}>
                  <td>
                    <time dateTime={round.startedAt}>
                      {time.format(new Date(round.startedAt))}
                    </time>
                  </td>
                  <td>{round.hazards}</td>
                  <td>
                    {round.opened.length - (round.status === 'HAZARD' ? 1 : 0)}
                  </td>
                  <td>{labels[round.status]}</td>
                  <td>{number.format(round.entry)}</td>
                  <td>{number.format(round.award)}</td>
                  <td>{number.format(round.award / round.entry)}×</td>
                  <td>{signed.format(round.award - round.entry)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No recent rounds.</p>
      )}
    </section>
  );
}

export function ArcadeMinefield({
  initial,
  mode,
}: {
  initial: MinefieldView;
  mode: MinefieldMode;
}) {
  const [view, setView] = useState(initial);
  const modeScale = mode === 'real' ? 100 : 8;
  const [entry, setEntry] = useState(initial.settings.entries[0]);
  const [hazards, setHazards] = useState(initial.settings.hazards[0]);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState('');
  const [proofResult, setProofResult] = useState('');
  const sending = useRef(false);
  const audio = useMineAudio();
  const { round, settings } = view;
  const active = round?.status === 'ACTIVE';
  const settled = round && !active ? round : null;
  const step = round?.opened.length ?? 0;
  const firstQuote = (adjustment: number) =>
    Number(
      minefieldPayout(
        BigInt(entry * modeScale),
        hazards,
        1,
        settings.targetBps,
        adjustment,
      ),
    ) / modeScale;
  const nextPayout: [number, number] | null = active
    ? round.next
    : [
        firstQuote(minefieldRewards.common.adjustment),
        firstQuote(minefieldRewards.legendary.adjustment),
      ];
  const allowed =
    maximumPayout(entry, hazards, settings.targetBps, true) <=
    BigInt(settings.payoutLimit) * 100n;
  const blocked =
    view.blocked ||
    (!view.available
      ? 'New rounds in this mode are unavailable. Check settings or fund the wallet.'
      : !allowed
        ? 'That bet exceeds the full-clear payout cap at this difficulty.'
        : entry > settings.entryLimit || entry > view.remainingEntry
          ? 'This bet exceeds the current entry limit.'
          : entry > view.balance
            ? 'Insufficient Credits for this bet.'
            : '');
  const last = round?.opened.at(-1);
  const latestDiscovery = round?.discoveries.at(-1);
  const shownSquigs = settled?.proof?.squigs ?? round?.discoveries ?? [];
  const lost = round?.status === 'HAZARD';
  const gross = round?.payout ?? 0;
  const boardLocked = busy || stale;

  async function request(command?: MinefieldCommand) {
    if (sending.current) return;
    audio.arm();
    sending.current = true;
    setBusy(true);
    setNotice('');
    setProofResult('');
    try {
      const response = await fetch(api + '?mode=' + mode, {
        cache: 'no-store',
        ...(command && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setStale(true);
        setNotice(result.error ?? 'Could not confirm the action.');
        return;
      }
      const snapshot: MinefieldView = result;
      setView(snapshot);
      setStale(false);
      if (!command) return;
      if (snapshot.round?.status === 'HAZARD') audio.play('hazard');
      else if (
        snapshot.round?.status === 'CLEARED' ||
        snapshot.round?.status === 'CASHED_OUT'
      )
        audio.play('secured');
      else if (command.action === 'dig') audio.play('dig');
      else audio.play('start');
    } catch {
      setStale(true);
      setNotice('Connection interrupted. Reconnect to check your saved round.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function verify(saved: MinefieldRoundView) {
    if (!saved.proof) return;
    try {
      const message = boardMessage(
        saved.id,
        saved.proof.nonce,
        saved.proof.hazards,
        saved.proof.squigs,
      );
      const bytes = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(message),
      );
      const hex = Array.from(new Uint8Array(bytes), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      setProofResult(
        hex === saved.commitment
          ? 'Board matches its published commitment.'
          : 'Board commitment mismatch.',
      );
    } catch {
      setProofResult('This browser could not check the commitment.');
    }
  }

  return (
    <>
      <div
        className="mine-cabinet"
        data-result={round?.status ?? 'READY'}
        aria-busy={busy}
      >
        <div className="mine-meter">
          <div>
            <small>
              {mode === 'real' ? 'Real Credits' : 'Practice Credits'}
            </small>
            <strong>{number.format(view.balance)}</strong>
          </div>
          <div>
            <small>Safe excavations</small>
            <strong>
              {step - (lost ? 1 : 0)} / {25 - (round?.hazards ?? hazards)}
            </strong>
          </div>
          <div>
            <small>{settled ? 'Gross payout' : 'Secure now'}</small>
            <strong>{number.format(gross)}</strong>
          </div>
        </div>
        <div
          className="mine-board"
          aria-label="Five by five excavation board"
          key={round?.id ?? 'ready'}
        >
          {Array.from({ length: minefieldSize }, (_, index) => {
            const opened = round?.opened.includes(index) ?? false;
            const disclosed = !!settled || opened;
            const hazard = settled?.proof?.hazards.includes(index);
            const squig = shownSquigs.find((squig) => squig.index === index);
            const item =
              finds[
                (index * 13 + (round ? parseInt(round.id[0], 16) : 0)) %
                  finds.length
              ];
            return (
              <button
                key={index}
                className="mine-tile"
                type="button"
                data-tile={disclosed ? (hazard ? 'hazard' : 'safe') : 'stone'}
                data-latest={index === last && opened ? 'true' : undefined}
                data-inspected={settled && !opened ? 'true' : undefined}
                data-rarity={squig?.tier}
                aria-label={`Tile ${index + 1}${squig ? `: ${tierLabel(squig.tier)} Squig #${squig.tokenId}` : disclosed ? (hazard ? ': mine, Squigs Custom #2' : ': ' + item) : ': unexcavated'}`}
                disabled={!active || opened || boardLocked}
                onClick={() =>
                  round &&
                  void request({ action: 'dig', id: round.id, index, step })
                }
              >
                {hazard ? (
                  <>
                    {mineArtwork}
                    <span className="mine-token" aria-hidden="true">
                      Mine
                    </span>
                  </>
                ) : squig ? (
                  <>
                    <Artwork
                      src={squigArtwork(squig.tokenId)}
                      alt=""
                      sizes="(max-width: 520px) 16vw, 96px"
                    />
                    <span className="mine-token" aria-hidden="true">
                      #{squig.tokenId}
                    </span>
                  </>
                ) : (
                  <svg viewBox="0 0 96 96" aria-hidden="true">
                    <use href={symbols + (disclosed ? item : 'stone')} />
                  </svg>
                )}
                {!disclosed && (
                  <small aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </small>
                )}
              </button>
            );
          })}
        </div>
        <div className="mine-controls">
          {latestDiscovery && (
            <p
              className="mine-discovery"
              data-rarity={latestDiscovery.tier}
              role="status"
            >
              {tierLabel(latestDiscovery.tier)} Squig #{latestDiscovery.tokenId}
              <strong>
                {signed.format(latestDiscovery.added)} Credits on that dig
              </strong>
            </p>
          )}
          {active && round ? (
            <>
              <p className="mine-kicker">
                Bet {number.format(round.entry)} · {round.hazards} hazards
              </p>
              <div className="mine-quote">
                <div>
                  <small>Gross multiplier</small>
                  <strong>{number.format(gross / round.entry)}×</strong>
                </div>
                <div>
                  <small>Next safe dig</small>
                  <strong>{quoteRange(nextPayout)}</strong>
                  <small>Credits gross</small>
                </div>
                <div>
                  <small>Net if secured</small>
                  <strong>{signed.format(gross - round.entry)}</strong>
                </div>
              </div>
              <button
                type="button"
                className="mine-action"
                disabled={!step || boardLocked}
                onClick={() =>
                  void request({ action: 'cashout', id: round.id, step })
                }
              >
                Secure {number.format(gross)} Credits
              </button>
              {!step && (
                <button
                  className="mine-secondary"
                  type="button"
                  disabled={boardLocked}
                  onClick={() =>
                    void request({ action: 'leave', id: round.id, step: 0 })
                  }
                >
                  Leave site · forfeits bet
                </button>
              )}
            </>
          ) : (
            <>
              {settled && (
                <div className="mine-result" role="status">
                  {lost ? (
                    mineArtwork
                  ) : (
                    <svg viewBox="0 0 96 96" aria-hidden="true">
                      <use
                        href={
                          symbols +
                          (settled.status === 'LEFT' ? 'stone' : 'cache')
                        }
                      />
                    </svg>
                  )}
                  <div>
                    <h2>{labels[settled.status]}</h2>
                    {lost && <p>Squigs Custom #2 ended the round.</p>}
                    <p>
                      {number.format(settled.award)} Credits returned ·{' '}
                      {signed.format(settled.award - settled.entry)} net
                    </p>
                  </div>
                </div>
              )}
              <fieldset disabled={boardLocked}>
                <legend>Bet</legend>
                <div className="mine-options">
                  {settings.entries.map((amount) => (
                    <button
                      type="button"
                      key={amount}
                      aria-pressed={entry === amount}
                      onClick={() => {
                        audio.arm();
                        audio.play('click');
                        setEntry(amount);
                      }}
                    >
                      {amount}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset disabled={boardLocked}>
                <legend>Hazards</legend>
                <div className="mine-options">
                  {settings.hazards.map((count) => (
                    <button
                      type="button"
                      key={count}
                      aria-pressed={hazards === count}
                      onClick={() => {
                        audio.arm();
                        audio.play('click');
                        setHazards(count);
                      }}
                    >
                      {count}
                      <small>{difficulty[count] ?? 'hazards'}</small>
                    </button>
                  ))}
                </div>
              </fieldset>
              <p className="mine-entry-quote">
                {(
                  (100 * Number(minefieldOdds(hazards, 1).surviving)) /
                  25
                ).toFixed(0)}
                % first-dig survival · {quoteRange(nextPayout)} Credits gross on
                first safe dig
              </p>
              {blocked && <p role="status">{blocked}</p>}
              <button
                type="button"
                className="mine-action"
                disabled={boardLocked || !!blocked}
                onClick={() =>
                  void request({
                    action: 'start',
                    id: crypto.randomUUID(),
                    mode,
                    entry,
                    hazards,
                    revision: view.revision,
                  })
                }
              >
                Start dig · {entry} Credits
              </button>
            </>
          )}
          {notice && <p role="status">{notice}</p>}
          {stale && (
            <button
              type="button"
              className="mine-secondary"
              disabled={busy}
              onClick={() => void request()}
            >
              Reconnect and check round
            </button>
          )}
          {busy && <p role="status">Confirming with the Arcade…</p>}
          <div className="mine-audio">
            <button
              type="button"
              aria-pressed={audio.settings.effects}
              onClick={() => audio.toggle('effects')}
            >
              Sound FX
            </button>
            <button
              type="button"
              aria-pressed={audio.settings.music}
              onClick={() => audio.toggle('music')}
            >
              Music
            </button>
          </div>
        </div>
      </div>
      <details className="mine-rules">
        <summary>Excavation rules and payouts</summary>
        <p>
          Pick a bet and hazard count. Dig any tile. Safe discoveries raise the
          gross payout. Hitting a Squigs Custom #2 mine ends the round and costs
          the bet. Secure your payout after any safe dig, or clear all safe
          tiles for automatic settlement.
        </p>
        <p>
          The payout starts with the bet, target return, and survival odds. Each
          Squig’s rarity changes the value of that safe dig. Results round down
          to the nearest {mode === 'practice' ? 'eighth' : 'hundredth'} of a
          Credit. Current target return {(settings.targetBps / 100).toFixed(2)}
          %. New rounds use a full-board payout cap of{' '}
          {number.format(settings.payoutLimit)} Credits and a daily entry limit
          of {number.format(settings.dailyEntryLimit)} Credits per mode,
          resetting at 00:00 UTC.
        </p>
        <p>
          Practice Credits are non-redeemable. You can resume an open round on
          the same account. Squig tiles use artwork from the Reloaded
          collection.
        </p>
        <p>
          Rarity odds on a safe dig{' '}
          {minefieldTiers
            .map(
              (tier) =>
                tierLabel(tier) + ' ' + minefieldRewards[tier].chance + '%',
            )
            .join(' · ')}
        </p>
        {(active || allowed) && (
          <details className="mine-paytable">
            <summary>
              {active
                ? round.rarity
                  ? 'This round’s base payout table'
                  : 'This round’s payout table'
                : 'Base payout table for this selection'}
            </summary>
            {(!active || round.rarity) && (
              <p>
                Base payouts use the survival odds before rarity adjustments.
              </p>
            )}
            <div
              className="arcade-history"
              role="region"
              aria-label="Minefield payout table"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Safe digs</th>
                    <th scope="col">Survival</th>
                    <th scope="col">Gross</th>
                    <th scope="col">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(
                    {
                      length:
                        minefieldSize - (active ? round.hazards : hazards),
                    },
                    (_, offset) => {
                      const digs = offset + 1;
                      const quotedHazards = active ? round.hazards : hazards;
                      const quotedEntry = active ? round.entry : entry;
                      const target = active
                        ? round.targetBps
                        : settings.targetBps;
                      const { surviving, total } = minefieldOdds(
                        quotedHazards,
                        digs,
                      );
                      const award =
                        Number(
                          minefieldPayout(
                            BigInt(quotedEntry * modeScale),
                            quotedHazards,
                            digs,
                            target,
                          ),
                        ) / modeScale;
                      return (
                        <tr key={digs}>
                          <th scope="row">{digs}</th>
                          <td>
                            {Number(
                              (
                                (100 * Number(surviving)) /
                                Number(total)
                              ).toPrecision(3),
                            )}
                            %
                          </td>
                          <td>{number.format(award)} Credits</td>
                          <td>{signed.format(award - quotedEntry)}</td>
                        </tr>
                      );
                    },
                  )}
                </tbody>
              </table>
            </div>
          </details>
        )}
        {round && (
          <div className="mine-proof">
            <h3>Board commitment</h3>
            <code>{round.commitment}</code>
            {round.proof && (
              <>
                <p>
                  Round <code>{round.id}</code>
                </p>
                <p>
                  Nonce <code>{round.proof.nonce}</code>
                </p>
                <p>
                  Hazard indices (starting at 0){' '}
                  <code>{round.proof.hazards.join(', ')}</code>
                </p>
                <button
                  type="button"
                  className="button"
                  onClick={() => void verify(round)}
                >
                  Verify revealed board
                </button>
                <p role="status">{proofResult}</p>
              </>
            )}
          </div>
        )}
      </details>
      <MinefieldRecords view={view} />
    </>
  );
}
