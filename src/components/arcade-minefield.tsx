'use client';

import {
  ArcadeCreditReading,
  useArcadeSoundAllowed,
  soundAllowed as arcadeSoundAllowed,
} from './arcade-runtime';

import { ArcadeWagerSteps } from './arcade-wager-steps';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Artwork } from './artwork';
import { squigArtwork } from '@/domain/assets';
import {
  boardMessage,
  maximumPayout,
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
const percent = new Intl.NumberFormat('en-CA', {
  style: 'percent',
  maximumFractionDigits: 1,
});
const time = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Toronto',
});
const labels = {
  ACTIVE: 'Hunting',
  HAZARD: 'Caught by the Mysterious One',
  CASHED_OUT: 'Cashed out',
  CLEARED: 'All Squigs found',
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
  const soundAllowed = useArcadeSoundAllowed();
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
      if (document.visibilityState !== 'visible' || !arcadeSoundAllowed())
        return;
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
      if (context && soundAllowed)
        tone(context, 420, 0, 0.1, 'triangle', 0.115);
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
    if (!soundAllowed || !settings.effects || !audio.current) return;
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
    <details className="mine-records" id="hunt-records">
      <summary>Hunt records</summary>
      <dl className="mine-stats">
        <div>
          <dt>Rounds</dt>
          <dd>{number.format(stats.played)}</dd>
        </div>
        <div>
          <dt>Escapes</dt>
          <dd>{number.format(stats.escapes)}</dd>
        </div>
        <div>
          <dt>Times caught</dt>
          <dd>{number.format(stats.hits)}</dd>
        </div>
        <div>
          <dt>Best payout</dt>
          <dd>{number.format(stats.bestMultiplier)}×</dd>
        </div>
        <div>
          <dt>Most Squigs in one hunt</dt>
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
          aria-label="Recent Portal Hunt rounds"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Started</th>
                <th scope="col">Trap portals</th>
                <th scope="col">Squigs found</th>
                <th scope="col">Result</th>
                <th scope="col">Entry</th>
                <th scope="col">Returned</th>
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
    </details>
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
  const activeEntry = active ? round.entry : entry;
  const trapPortals = active ? round.hazards : hazards;
  const safeOpened = active ? round.opened.length : 0;
  const currentAdjustment = active
    ? round.discoveries.reduce(
        (sum, squig) => sum + minefieldRewards[squig.tier].adjustment,
        0,
      )
    : 0;
  const nextQuote = (adjustment: number) =>
    Number(
      minefieldPayout(
        BigInt(activeEntry * modeScale),
        trapPortals,
        safeOpened + 1,
        active ? round.targetBps : settings.targetBps,
        currentAdjustment + adjustment,
      ),
    ) / modeScale;
  const usesRarity = !active || round.rarity;
  const quotes = usesRarity
    ? minefieldTiers.map((tier) => ({
        name: tierLabel(tier),
        chance: minefieldRewards[tier].chance,
        gross: nextQuote(minefieldRewards[tier].adjustment),
      }))
    : [{ name: 'Any Squig', chance: 100, gross: nextQuote(0) }];
  const nextPayout: [number, number] = [quotes[0].gross, quotes.at(-1)!.gross];
  const unopened = minefieldSize - safeOpened;
  const safePercent = percent.format((unopened - trapPortals) / unopened);
  const trapPercent = percent.format(trapPortals / unopened);
  const allowed =
    maximumPayout(entry, hazards, settings.targetBps, true) <=
    BigInt(settings.payoutLimit) * 100n;
  const blocked =
    view.blocked ||
    (!view.available
      ? 'New hunts in this mode are paused in settings.'
      : !allowed
        ? 'That entry could pay more than the full-board limit. Choose a smaller entry or fewer traps.'
        : entry > settings.entryLimit || entry > view.remainingEntry
          ? 'This entry exceeds your current Credit limit.'
          : entry > view.balance
            ? 'Insufficient Credits for this entry.'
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
      <ArcadeCreditReading
        mode={mode}
        balance={view.available ? view.balance : null}
      />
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
            <small>Squigs found</small>
            <strong>
              {step - (lost ? 1 : 0)} / {25 - (round?.hazards ?? hazards)}
            </strong>
          </div>
          <div>
            <small>{settled ? 'Credits returned' : 'Cash out now'}</small>
            <strong>{number.format(gross)}</strong>
          </div>
        </div>
        <div
          className="mine-board"
          aria-label="Five by five portal board"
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
                aria-label={`Portal ${index + 1}: ${hazard ? 'the Mysterious One' : squig ? `${tierLabel(squig.tier)} Squig #${squig.tokenId}` : disclosed ? 'safe' : 'closed'}`}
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
                      {opened ? 'Caught' : 'Trap'}
                    </span>
                  </>
                ) : squig ? (
                  <Artwork
                    src={squigArtwork(squig.tokenId)}
                    alt=""
                    sizes="(max-width: 520px) 16vw, 96px"
                  />
                ) : disclosed ? (
                  <svg viewBox="0 0 96 96" aria-hidden="true">
                    <use href={symbols + item} />
                  </svg>
                ) : (
                  <span className="hunt-portal" aria-hidden="true" />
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
                {signed.format(latestDiscovery.added)} Credits added to the
                cashout
              </strong>
            </p>
          )}
          {active && round ? (
            <>
              <p className="mine-kicker">
                Entry {number.format(round.entry)} Credits · {round.hazards}{' '}
                trap portals
              </p>
              <div className="mine-quote">
                <div>
                  <small>Next portal is safe</small>
                  <strong>{safePercent}</strong>
                </div>
                <div>
                  <small>If you find a Squig</small>
                  <strong>{quoteRange(nextPayout)}</strong>
                  <small>Credits returned</small>
                </div>
                <div>
                  <small>Net if you cash out</small>
                  <strong>
                    {safeOpened ? signed.format(gross - round.entry) : '—'}
                  </strong>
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
                Cash out {number.format(gross)} Credits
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
                  Leave hunt · entry is lost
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
                    {lost && (
                      <p>The entry and any unclaimed payout are lost.</p>
                    )}
                    <p>
                      {number.format(settled.award)} Credits returned ·{' '}
                      {signed.format(settled.award - settled.entry)} net
                    </p>
                  </div>
                </div>
              )}
              <fieldset disabled={boardLocked}>
                <legend>Entry Credits</legend>
                <ArcadeWagerSteps
                  value={entry}
                  options={settings.entries.filter(
                    (amount) =>
                      amount <= settings.entryLimit &&
                      amount <= view.balance &&
                      amount <= view.remainingEntry &&
                      maximumPayout(
                        amount,
                        hazards,
                        settings.targetBps,
                        true,
                      ) <=
                        BigInt(settings.payoutLimit) * 100n,
                  )}
                  onChange={setEntry}
                />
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
                <legend>Trap portals</legend>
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
                      <small>{difficulty[count] ?? 'traps'}</small>
                    </button>
                  ))}
                </div>
              </fieldset>
              <p className="mine-entry-quote">
                {safePercent} chance the first portal is safe. Finding a Squig
                returns {quoteRange(nextPayout)} Credits if you cash out then.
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
                Start hunt · {entry} Credits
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
        <summary>Rules and paytable</summary>
        <ol>
          <li>
            Choose your entry and the number of trap portals. A hunt has 25
            portals.
          </li>
          <li>
            Open any portal. Finding a Squig increases your available cashout.
            Rarer Squigs add more at the same point in a hunt.
          </li>
          <li>
            Cash out after any safe reveal, or keep opening portals. Find every
            Squig and your payout is credited automatically.
          </li>
          <li>
            Open a trap portal and the Mysterious One catches you. You receive 0
            Credits and lose your entry.
          </li>
        </ol>
        <p>
          <strong>Credits returned</strong> is what goes into your wallet,
          including any part of your entry you recover. <strong>Net</strong> is
          what you gain or lose after subtracting the entry. For example, a
          35-Credit cashout after a 25-Credit entry is a 10-Credit gain.
        </p>
        <p>
          {mode === 'real'
            ? 'Real Credits are available only to the verified Arcade admin.'
            : 'Practice uses its own Credits balance.'}{' '}
          The target return for this {active ? 'hunt' : 'selection'} is{' '}
          {((active ? round.targetBps : settings.targetBps) / 100).toFixed(2)}%
          before rounding. This is a long-run average, and each hunt pays based
          on its outcomes. Payouts round down to the nearest{' '}
          {mode === 'real' ? 'hundredth' : 'eighth'} of a Credit.
        </p>
        {(active || allowed) && (
          <div className="mine-paytable">
            <h3>
              {active
                ? 'What the next portal could pay'
                : 'What your first portal could pay'}
            </h3>
            <p>
              {safePercent} chance to find a Squig. Rarity odds below apply
              after a safe reveal. Amounts show your total if you cash out
              immediately after that reveal.
            </p>
            <div
              className="arcade-history"
              role="region"
              aria-label="Portal Hunt payout table"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Outcome</th>
                    <th scope="col">Rarity if safe</th>
                    <th scope="col">Credits returned</th>
                    <th scope="col">Net Credits</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((quote) => (
                    <tr key={quote.name}>
                      <th scope="row">{quote.name}</th>
                      <td>{quote.chance}%</td>
                      <td>{number.format(quote.gross)}</td>
                      <td>{signed.format(quote.gross - activeEntry)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">Mysterious One</th>
                    <td>{trapPercent} to get caught</td>
                    <td>0</td>
                    <td>{signed.format(-activeEntry)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
        <p>
          New hunts have a {number.format(settings.payoutLimit)}-Credit
          full-board payout limit and a{' '}
          {number.format(settings.dailyEntryLimit)}-Credit daily entry limit per
          mode. Daily limits reset at 00:00 UTC.
        </p>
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
                  Trap portal indices (starting at 0){' '}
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
