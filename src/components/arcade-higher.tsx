'use client';

import { ArcadeCreditReading, useArcadeSoundAllowed } from './arcade-runtime';

import { ArcadeWagerSteps } from './arcade-wager-steps';

import { useEffect, useRef, useState } from 'react';
import { Artwork } from '@/components/artwork';
import { squigArtwork } from '@/domain/assets';
import {
  higherProof,
  type HigherCard,
  type HigherCommand,
  type HigherMode,
  type HigherRoundView,
  type HigherView,
} from '@/domain/arcade-higher';

const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });
const pct = (value: number) => (value * 100).toFixed(2) + '%';
const label = (value: string) => value[0].toUpperCase() + value.slice(1);
const net = (amount: number) => (amount > 0 ? '+' : '') + format.format(amount);
const milestones = new Map([
  [1, 'Ugly Beginner'],
  [2, 'Specimen Spotter'],
  [3, 'Ugly Enthusiast'],
  [5, 'Certified Ugly'],
  [7, 'Specimen Specialist'],
  [10, 'Master of Ugly'],
  [15, 'Ugly Oracle'],
  [20, 'The All-Seeing Ugly'],
]);
const endLabels = {
  ACTIVE: 'Round in progress',
  LOST: 'Incorrect prediction',
  COLLECTED: 'Reward collected',
  LIMIT: 'Reward collected automatically',
  LEFT: 'Entry forfeited',
};
const sounds = {
  start: [160, 220, 280],
  predict: [160, 340],
  correct: [360, 520, 690],
  lost: [230, 135, 75],
  legendary: [310, 410, 570, 780, 1030],
  streak: [320, 400, 520, 680],
  collect: [370, 490, 620, 860],
  leave: [180, 115],
};

function useHigherAudio() {
  const soundAllowed = useArcadeSoundAllowed();
  const audio = useRef<AudioContext | null>(null);
  const [prefs, setPrefs] = useState({ effects: true, music: false });
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const stored =
          localStorage.getItem('ugly-arcade-higher-audio') ??
          localStorage.getItem('ugly-arcade-minefield-audio');
        if (stored) {
          const [effects, music] = stored.split(',');
          setPrefs({ effects: effects === '1', music: music === '1' });
        }
      } catch {}
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function arm() {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => undefined);
      setArmed(true);
    } catch {}
  }

  function play(event: keyof typeof sounds) {
    if (!soundAllowed || !prefs.effects || !audio.current) return;
    sounds[event].forEach((note, index) =>
      tone(audio.current!, note, index * 0.063, 0.045),
    );
  }

  useEffect(() => {
    const context = audio.current;
    if (!soundAllowed || !prefs.music || !armed || !context) return;
    let step = 0;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        tone(
          context,
          [98, 123, 146, 131, 98, 123, 164, 146][step++ % 8],
          0,
          0.018,
        );
    }, 640);
    return () => window.clearInterval(timer);
  }, [armed, prefs.music, soundAllowed]);

  function toggle(key: keyof typeof prefs) {
    arm();
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      localStorage.setItem(
        'ugly-arcade-higher-audio',
        Number(next.effects) + ',' + Number(next.music),
      );
    } catch {}
  }

  return { prefs, arm, play, toggle };
}

function tone(
  context: AudioContext,
  frequency: number,
  delay: number,
  volume: number,
) {
  if (context.state !== 'running') return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime + delay;
  oscillator.type = 'triangle';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.19);
}

function Card({
  specimen,
  title,
  reveal = false,
}: {
  specimen: HigherCard;
  title: string;
  reveal?: boolean;
}) {
  return (
    <figure
      className="higher-card"
      data-rarity={specimen.rarity}
      data-reveal={reveal || undefined}
    >
      <figcaption>
        <span>{title}</span>
        <b>#{specimen.tokenId}</b>
      </figcaption>
      <Artwork
        src={squigArtwork(specimen.tokenId)}
        alt={specimen.name}
        sizes="(max-width: 560px) 44vw, 255px"
      />
      <div className="higher-card-score">
        <strong>
          {specimen.points} <small>UP</small>
        </strong>
        <span>
          {label(specimen.rarity)}
          {specimen.og ? ' · OG' : ''}
        </span>
      </div>
    </figure>
  );
}

type Reveal = HigherRoundView['history'][number];
async function verifyReveal(
  round: HigherRoundView,
  reveal: Reveal,
  index: number,
) {
  const input = higherProof(
    round.id,
    round.deck,
    index,
    reveal.from,
    reveal.to,
    reveal.nonce,
  );
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input),
  );
  return (
    Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('') === reveal.hash
  );
}

function RoundLog({ round }: { round: HigherRoundView }) {
  const [result, setResult] = useState('');
  return (
    <details className="higher-panel higher-proof">
      <summary>Round log and card commitments</summary>
      <p>
        Opening specimen #{round.initial.tokenId} · {round.initial.points} UP
      </p>
      {round.commitment && (
        <p>
          Next card commitment <code>{round.commitment}</code>
        </p>
      )}
      {round.history.map((move, index) => (
        <div key={move.hash} className="higher-proof-row">
          <p>
            {move.previous.points} → {move.revealed.points} UP ·{' '}
            {label(move.chosen)} · {pct(move.eligible / move.total)} ·{' '}
            {move.correct ? 'Correct' : 'Incorrect'}
          </p>
          <code>{move.hash}</code>
          <button
            className="button"
            type="button"
            onClick={async () => {
              try {
                const valid = await verifyReveal(round, move, index);
                setResult(
                  valid
                    ? 'Prediction ' + (index + 1) + ' matches its commitment.'
                    : 'Commitment mismatch.',
                );
              } catch {
                setResult('Commitment check unavailable.');
              }
            }}
          >
            Verify prediction {index + 1}
          </button>
        </div>
      ))}
      {result && <p role="status">{result}</p>}
    </details>
  );
}

export function HigherRecords({ view }: { view: HigherView }) {
  const [shown, setShown] = useState(24);
  const [reviewId, setReviewId] = useState('');
  const { stats, archive } = view;
  const review = view.history.find((round) => round.id === reviewId);
  return (
    <>
      <details className="higher-panel" id="specimen-records">
        <summary>Personal history and stats</summary>
        <dl className="higher-stats">
          {(
            [
              ['Finished rounds', stats.rounds],
              ['Correct predictions', stats.correct],
              [
                'Accuracy',
                stats.attempts ? pct(stats.correct / stats.attempts) : '—',
              ],
              ['Longest streak', stats.streak],
              [
                'Best settled multiplier',
                format.format(stats.multiplier) + '×',
              ],
              ['Credits entered', format.format(stats.entered)],
              ['Credits returned', format.format(stats.paid)],
              ['Net Credits', net(stats.paid - stats.entered)],
            ] as const
          ).map(([heading, value]) => (
            <div key={heading}>
              <dt>{heading}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {view.history.length ? (
          <div
            className="arcade-history"
            tabIndex={0}
            role="region"
            aria-label="Recent rounds"
          >
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Opening</th>
                  <th>Streak</th>
                  <th>Result</th>
                  <th>Entry</th>
                  <th>Returned</th>
                  <th>Net</th>
                  <th>Log</th>
                </tr>
              </thead>
              <tbody>
                {view.history.map((round) => (
                  <tr key={round.id}>
                    <td>
                      <time dateTime={round.createdAt}>
                        {new Date(round.createdAt).toLocaleDateString('en-CA', {
                          timeZone: 'UTC',
                        })}
                      </time>
                    </td>
                    <td>#{round.initial.tokenId}</td>
                    <td>{round.correct}</td>
                    <td>{endLabels[round.status]}</td>
                    <td>{format.format(round.entry)}</td>
                    <td>{format.format(round.award)}</td>
                    <td>{net(round.award - round.entry)}</td>
                    <td>
                      <button
                        className="button"
                        type="button"
                        aria-pressed={reviewId === round.id}
                        onClick={() =>
                          setReviewId(reviewId === round.id ? '' : round.id)
                        }
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No finished rounds yet.</p>
        )}
        {review && <RoundLog round={review} key={review.id} />}
      </details>
      <details className="higher-panel">
        <summary>Specimen encounter archive</summary>
        <p>
          {format.format(archive.count)} unique Squigs · {archive.legendary}{' '}
          Legendary · {pct(archive.covered / archive.total)} of the current deck
        </p>
        <p>
          Encounters are a game record. They do not grant NFT ownership or
          record a discovery in UglyDex.
        </p>
        {archive.species.length > 0 && (
          <p>Species {archive.species.join(' · ')}</p>
        )}
        {archive.rarities.length > 0 && (
          <p>Rarities {archive.rarities.map(label).join(' · ')}</p>
        )}
        <ul className="higher-archive">
          {archive.cards.slice(0, shown).map((item) => (
            <li key={item.tokenId} data-rarity={item.rarity}>
              <Artwork src={squigArtwork(item.tokenId)} alt={''} sizes="96px" />
              <b>#{item.tokenId}</b>
              <small>{item.points} UP</small>
            </li>
          ))}
        </ul>
        {shown < archive.cards.length && (
          <button
            className="button"
            type="button"
            onClick={() => setShown(shown + 24)}
          >
            Show more encounters
          </button>
        )}
      </details>
    </>
  );
}

export function ArcadeHigher({
  initial,
  mode,
}: {
  initial: HigherView;
  mode: HigherMode;
}) {
  const [view, setView] = useState(initial);
  const [entry, setEntry] = useState(
    initial.settings.entries.find(
      (amount) =>
        amount <= initial.balance && amount <= initial.settings.entryLimit,
    ) ?? initial.settings.entries[0],
  );
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState('');
  const [revealing, setRevealing] = useState(false);
  const sending = useRef(false);
  const revealTimer = useRef<number | null>(null);
  const audio = useHigherAudio();
  const { round, settings } = view;
  const active = round?.status === 'ACTIVE';
  const last = round?.history.at(-1);
  const locked = busy || stale || revealing;
  const showingComparison = !!last && (revealing || !active);
  const canStart =
    !view.blocked && entry <= view.balance && entry <= settings.entryLimit;
  useEffect(
    () => () => {
      if (revealTimer.current !== null)
        window.clearTimeout(revealTimer.current);
    },
    [],
  );

  async function request(command?: HigherCommand) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setNotice('');
    if (command) {
      audio.arm();
      if (command.action === 'predict') audio.play('predict');
    }
    try {
      const response = await fetch(
        '/api/arcade/higher?mode=' + mode,
        command
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(command),
              cache: 'no-store',
            }
          : { cache: 'no-store' },
      );
      const payload = await response.json();
      if (!response.ok) {
        setNotice(payload.error ?? 'The action could not be confirmed.');
        setStale(response.status >= 500 || response.status === 409);
        return;
      }
      const next: HigherView = payload;
      setView(next);
      setStale(false);
      if (command?.action === 'predict') {
        const revealed = next.round?.history.at(-1);
        const effect =
          next.round?.status === 'LOST'
            ? 'lost'
            : next.round?.status === 'LIMIT'
              ? 'collect'
              : next.round && milestones.has(next.round.correct)
                ? 'streak'
                : 'correct';
        if (revealed?.revealed.legendary) audio.play('legendary');
        else audio.play(effect);
        if (
          next.round?.status === 'ACTIVE' &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
          setRevealing(true);
          revealTimer.current = window.setTimeout(() => {
            setRevealing(false);
            revealTimer.current = null;
          }, 480);
        }
      } else if (command) audio.play(command.action);
    } catch {
      setNotice(
        'Connection interrupted. Check your saved round before retrying.',
      );
      setStale(true);
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }

  return (
    <>
      <ArcadeCreditReading mode={mode} balance={view.balance} />
      <div className="higher-cabinet">
        <dl className="higher-meter">
          <div>
            <dt>{mode === 'practice' ? 'Practice Credits' : 'Real Credits'}</dt>
            <dd>{format.format(view.balance)}</dd>
          </div>
          <div>
            <dt>Streak</dt>
            <dd>
              {round?.correct ?? 0}
              {round ? <small> / {round.limit}</small> : null}
            </dd>
          </div>
          <div>
            <dt>{active ? 'Collect now' : 'Returned'}</dt>
            <dd>{format.format(round?.gross ?? 0)}</dd>
          </div>
          <div>
            <dt>Multiplier</dt>
            <dd>
              {round ? format.format(round.gross / round.entry) + '×' : '—'}
            </dd>
          </div>
        </dl>
        <div className="higher-table" aria-label="Specimen display">
          {round ? (
            <Card
              key={(showingComparison ? last.previous : round.current).tokenId}
              specimen={showingComparison ? last.previous : round.current}
              title={showingComparison ? 'Previous' : 'Current'}
            />
          ) : (
            <div className="higher-card higher-back">
              <span>Opening specimen</span>
            </div>
          )}
          {showingComparison ? (
            <Card
              key={last.hash}
              specimen={last.revealed}
              title="Revealed"
              reveal
            />
          ) : (
            <div
              className="higher-card higher-back"
              data-turning={(busy && active) || undefined}
            >
              <span>Mystery specimen</span>
            </div>
          )}
        </div>
        <div className="higher-actions">
          {last && (
            <p
              className="higher-result"
              data-result={last.correct ? 'correct' : 'incorrect'}
              role="status"
            >
              {last.previous.points} → {last.revealed.points} UP ·{' '}
              {label(last.chosen)} was {last.correct ? 'correct' : 'incorrect'}
              {last.revealed.legendary && <> · Legendary reveal</>}
              {last.correct && round && milestones.has(round.correct) && (
                <> · {milestones.get(round.correct)}</>
              )}
            </p>
          )}
          {active && round ? (
            <>
              <div className="higher-choices">
                {round.options.map((choice) => (
                  <button
                    key={choice.direction}
                    className="higher-choice"
                    data-direction={choice.direction}
                    type="button"
                    disabled={locked || choice.gross === null}
                    onClick={() =>
                      void request({
                        action: 'predict',
                        id: round.id,
                        step: round.step,
                        direction: choice.direction,
                      })
                    }
                  >
                    <strong>
                      {choice.direction === 'higher' ? '↑ Higher' : '↓ Lower'}
                    </strong>
                    <span>{pct(choice.probability)} chance</span>
                    {choice.gross === null ? (
                      <small>Over payout limit</small>
                    ) : (
                      <>
                        <span>
                          {format.format(choice.gross)} Credits ·{' '}
                          {format.format(choice.multiplier ?? 0)}×
                        </span>
                        <small>
                          {net(choice.gross - round.entry)} net if correct
                        </small>
                      </>
                    )}
                  </button>
                ))}
              </div>
              <div className="higher-settle">
                <button
                  className="button higher-primary"
                  type="button"
                  disabled={locked || !round.correct}
                  onClick={() =>
                    void request({
                      action: 'collect',
                      id: round.id,
                      step: round.step,
                    })
                  }
                >
                  Collect {format.format(round.gross)} Credits
                </button>
                {round.correct ? (
                  <small>
                    Entry {round.entry} · {net(round.gross - round.entry)} net
                  </small>
                ) : (
                  <button
                    className="button"
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      void request({ action: 'leave', id: round.id, step: 0 })
                    }
                  >
                    Leave and forfeit entry
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {round && (
                <p className="higher-receipt" role="status">
                  <strong>{endLabels[round.status]}</strong> ·{' '}
                  {format.format(round.award)} returned · {round.entry} entry ·{' '}
                  {net(round.award - round.entry)} net
                </p>
              )}
              <fieldset disabled={locked}>
                <legend>Entry Credits</legend>
                <ArcadeWagerSteps
                  value={entry}
                  options={settings.entries.filter(
                    (amount) =>
                      amount <= settings.entryLimit && amount <= view.balance,
                  )}
                  onChange={setEntry}
                />
                <div className="higher-entries">
                  {settings.entries.map((amount) => (
                    <button
                      type="button"
                      key={amount}
                      className="button"
                      aria-pressed={entry === amount}
                      disabled={
                        amount > settings.entryLimit || amount > view.balance
                      }
                      onClick={() => setEntry(amount)}
                    >
                      {amount}
                    </button>
                  ))}
                </div>
              </fieldset>
              {view.blocked && <p role="status">{view.blocked}</p>}
              <button
                className="button higher-primary"
                type="button"
                disabled={locked || !canStart}
                onClick={() =>
                  void request({
                    action: 'start',
                    id: crypto.randomUUID(),
                    mode,
                    entry,
                    revision: view.revision,
                  })
                }
              >
                Enter · {entry} Credits
              </button>
            </>
          )}
          {notice && <p role="status">{notice}</p>}
          {stale && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void request()}
            >
              Check saved round
            </button>
          )}
          <div className="higher-audio">
            <button
              type="button"
              className="button"
              aria-pressed={audio.prefs.effects}
              onClick={() => audio.toggle('effects')}
            >
              Sound FX
            </button>
            <button
              type="button"
              className="button"
              aria-pressed={audio.prefs.music}
              onClick={() => audio.toggle('music')}
            >
              Music
            </button>
          </div>
        </div>
      </div>
      {round && (
        <details className="higher-panel">
          <summary>Current specimen details</summary>
          <p>
            {round.current.name} · {round.current.points} Ugly Points ·{' '}
            {label(round.current.rarity)}
            {round.current.species ? ' · ' + round.current.species : ''}
          </p>
          <dl className="higher-stats">
            {Object.entries(round.current.traits)
              .filter(([, value]) => value && value !== 'None')
              .map(([trait, value]) => (
                <div key={trait}>
                  <dt>{trait}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
        </details>
      )}
      <details className="higher-panel">
        <summary>Rules and paytable</summary>
        <ol>
          <li>
            Choose an entry and inspect the current Squig. Higher means more
            Ugly Points, and Lower means fewer.
          </li>
          <li>
            Each draw excludes every Squig tied with the current score. Every
            remaining card has an equal chance. A card can reappear after a
            different score.
          </li>
          <li>
            A correct prediction increases the amount available to collect.
            Collect after any correct answer or predict again without paying
            another entry.
          </li>
          <li>
            An incorrect prediction ends the round with zero returned. At an
            extreme score, the prediction limit, or when neither next payout
            fits the cap, your current reward is credited automatically.
          </li>
        </ol>
        <p>
          The choice buttons show the exact deck odds rounded for display, the
          total returned if correct, and the net after subtracting your entry. A
          correct prediction can return less than the entry. The{' '}
          {(
            (active && round ? round.targetBps : settings.targetBps) / 100
          ).toFixed(2)}
          % return factor applies once per round. Payouts round down to the
          nearest {mode === 'practice' ? 'eighth' : 'hundredth'} of a Credit.
        </p>
        <div
          className="arcade-history"
          role="region"
          aria-label="Higher or Uglier paytable"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Outcome</th>
                <th scope="col">Chance</th>
                <th scope="col">Credits returned</th>
                <th scope="col">Net Credits</th>
              </tr>
            </thead>
            <tbody>
              {active && round ? (
                round.options.map((choice) => (
                  <tr key={choice.direction}>
                    <th scope="row">{label(choice.direction)} is correct</th>
                    <td>{pct(choice.probability)}</td>
                    <td>
                      {choice.gross === null
                        ? 'Over payout limit'
                        : format.format(choice.gross)}
                    </td>
                    <td>
                      {choice.gross === null
                        ? '—'
                        : net(choice.gross - round.entry)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <th scope="row">Correct prediction</th>
                  <td>Based on the current Squig’s score</td>
                  <td>Shown after the opening draw</td>
                  <td>Payout minus entry</td>
                </tr>
              )}
              <tr>
                <th scope="row">Incorrect prediction</th>
                <td>Depends on your choice</td>
                <td>0</td>
                <td>
                  {active && round ? net(-round.entry) : 'Lose your entry'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          Opening cards have both higher and lower scores in the deck and at
          least one prediction that fits the payout limit. Legendary cards
          follow the same rules. Reveals do not transfer NFTs.
        </p>
      </details>
      {round && <RoundLog round={round} key={round.id} />}
      <HigherRecords view={view} />
    </>
  );
}
