'use client';

import { ArcadeCreditReading, soundAllowed } from './arcade-runtime';

import { ArcadeWagerSteps } from './arcade-wager-steps';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  quizEntry,
  quizBets,
  quizPayout,
  type QuizBet,
  quizLadder,
  quizRounds,
  quizTiming,
  type QuizCreditCommand,
  type QuizCreditView,
} from '@/domain/insquigniation-credits';

const endpoint = '/api/arcade/insquigniation/credits';
function playVerdict(audio: AudioContext, correct: boolean) {
  if (audio.state !== 'running' || !soundAllowed() || document.hidden) return;
  const notes = correct ? [440, 587, 784] : [220, 147];
  notes.forEach((pitch, index) => {
    const start = audio.currentTime + index * 0.055;
    const voice = audio.createOscillator();
    const level = audio.createGain();
    voice.type = 'triangle';
    voice.frequency.value = pitch;
    level.gain.setValueAtTime(0.045, start);
    level.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
    voice.connect(level).connect(audio.destination);
    voice.start(start);
    voice.stop(start + 0.14);
  });
}

const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });

async function request(
  mode: 'practice' | 'real',
  command?: QuizCreditCommand,
): Promise<QuizCreditView> {
  const response = await fetch(endpoint + '?mode=' + mode, {
    cache: 'no-store',
    ...(command && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    }),
  });
  const payload = await response.json();
  if (!response.ok)
    throw new Error(payload.error || 'The quiz could not respond.');
  return payload;
}

import { guestQuiz } from '@/client/guest-arcade';
export function GuestQuiz() {
  const [game] = useState(guestQuiz);
  return (
    <InsquigniationCredits
      mode="practice"
      initial={game.initial}
      guest={game.play}
    />
  );
}
export function InsquigniationCredits({
  guest,
  initial,
  mode = 'real',
}: {
  initial: QuizCreditView;
  guest?: ReturnType<typeof guestQuiz>['play'];
  mode?: 'practice' | 'real';
}) {
  const walletName = mode === 'practice' ? 'Practice Credits' : 'Real Credits';
  const [view, setView] = useState(initial);
  const [bet, setBet] = useState<QuizBet>(initial.run?.bet ?? quizEntry);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(0);
  const sending = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => undefined);
      audio.current = null;
    },
    [],
  );
  const timeoutAttempt = useRef('');
  const clock = useRef({ serverTime: 0, receivedAt: 0 });
  const run = view.run;
  const question = run?.question;
  const deadline = run?.deadline;
  const remaining =
    deadline && now ? Math.max(0, deadline - now) : quizTiming * 1000;
  const seconds = Math.ceil(remaining / 1000);

  const action = useCallback(
    async (command?: QuizCreditCommand) => {
      if (sending.current) return;
      sending.current = true;
      setBusy(true);
      setNotice('');
      if (
        command?.action === 'answer' &&
        command.option !== null &&
        soundAllowed()
      ) {
        try {
          audio.current ??= new AudioContext();
          void audio.current.resume().catch(() => undefined);
        } catch {}
      }
      try {
        const result = await (guest ? guest(command) : request(mode, command));
        setView(result);
        if (
          command?.action === 'answer' &&
          audio.current &&
          result.run?.feedback
        )
          playVerdict(audio.current, result.run.feedback.correct);
        setBlocked(false);
        setLeaving(false);
        if (!command) timeoutAttempt.current = '';
      } catch (error) {
        setNotice(
          error instanceof Error ? error.message : 'Could not reach the quiz.',
        );
        if (command) {
          try {
            setView(await (guest ? guest() : request(mode)));
            setBlocked(false);
          } catch {
            setBlocked(true);
          }
        } else setBlocked(true);
      } finally {
        sending.current = false;
        setBusy(false);
      }
    },
    [mode, guest],
  );

  const answer = useCallback(
    (option: number | null) => {
      if (blocked || leaving || !run || run.phase !== 'question') return;
      void action({ action: 'answer', id: run.id, index: run.index, option });
    },
    [action, blocked, leaving, run],
  );

  useEffect(() => {
    if (!deadline || !run || run.phase !== 'question') return;
    const key = run.id + ':' + run.index;
    if (clock.current.serverTime !== view.serverTime) {
      clock.current = {
        serverTime: view.serverTime,
        receivedAt: performance.now(),
      };
    }
    const tick = () => {
      const { serverTime, receivedAt } = clock.current;
      const time = serverTime + performance.now() - receivedAt;
      setNow(time);
      if (
        time > deadline + 150 &&
        !blocked &&
        !leaving &&
        !sending.current &&
        timeoutAttempt.current !== key
      ) {
        timeoutAttempt.current = key;
        answer(null);
      }
    };
    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [answer, blocked, deadline, leaving, run, view.serverTime]);

  useEffect(() => {
    if (!question || run?.phase !== 'question') return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !(event.target instanceof HTMLElement) ||
        event.target.matches('input, textarea, select, [contenteditable=true]')
      )
        return;
      const option = '1234'.indexOf(event.key);
      if (
        event.key.length === 1 &&
        option >= 0 &&
        option < question.options.length &&
        seconds > 0 &&
        !busy
      ) {
        event.preventDefault();
        answer(option);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer, busy, question, run?.phase, seconds]);

  const art =
    run?.phase === 'result'
      ? run.correct === quizRounds
        ? 'fullClear'
        : run.award >= run.bet
          ? 'hired'
          : run.award > 0
            ? 'correct'
            : 'gameOver'
      : run?.phase === 'feedback'
        ? run.feedback?.correct
          ? 'correct'
          : 'wrong'
        : question?.options.length === 2
          ? 'activeInterview'
          : 'hero';
  const finished = run?.phase === 'result';
  const active = !!run && !finished;

  function start() {
    void action({
      action: 'start',
      id: crypto.randomUUID(),
      revision: view.revision,
      bet,
    });
  }

  return (
    <section
      className="quiz-cabinet"
      aria-label={'InSquigniation ' + walletName + ' quiz'}
    >
      <ArcadeCreditReading
        mode={mode === 'practice' ? 'practice' : 'real'}
        balance={view.balanceUnits / 100}
      />
      <div className="quiz-scene" data-state={run?.phase ?? 'standby'}>
        {/* The original 16:9 office scenes are kept intact. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={'/arcade/office/' + art + '.webp'}
          alt=""
          width={1280}
          height={720}
        />
      </div>

      <div className="quiz-hud" aria-label="Quiz scoreboard">
        <div>
          <span>{walletName}</span>
          <strong>{format.format(view.balanceUnits / 100)}</strong>
        </div>
        <div>
          <span>Question</span>
          <strong>
            {run ? run.index + 1 : '—'}
            <small> / {quizRounds}</small>
          </strong>
        </div>
        <div>
          <span>Correct</span>
          <strong>{run?.correct ?? 0}</strong>
        </div>
        <div>
          <span>Streak</span>
          <strong>{run?.streak ?? 0}</strong>
        </div>
      </div>

      <div className="quiz-console">
        {(!run || finished) && (
          <>
            <h2>
              {finished
                ? run.left
                  ? 'Round ended'
                  : 'Round complete'
                : 'Ready to play?'}
            </h2>
            {finished ? (
              <dl className="quiz-result">
                <div>
                  <dt>Correct</dt>
                  <dd>
                    {run.correct} / {quizRounds}
                  </dd>
                </div>
                <div>
                  <dt>Bet</dt>
                  <dd>{run.bet} credits</dd>
                </div>
                <div>
                  <dt>Won</dt>
                  <dd>{run.award} credits</dd>
                </div>
                <div>
                  <dt>Net</dt>
                  <dd>
                    {run.award > run.bet ? '+' : ''}
                    {format.format(run.award - run.bet)} credits
                  </dd>
                </div>
              </dl>
            ) : (
              <p>
                {quizRounds} questions. {quizTiming} seconds per answer. Your
                payout is based on the number you get right.
              </p>
            )}
            <fieldset className="quiz-bets" disabled={busy || blocked}>
              <legend>Bet in {walletName}</legend>
              <ArcadeWagerSteps
                value={bet}
                options={view.availableBets}
                onChange={setBet}
              />
              {quizBets.map((amount) => (
                <label key={amount}>
                  <input
                    type="radio"
                    name="quiz-bet"
                    checked={bet === amount}
                    onChange={() => setBet(amount)}
                  />
                  <span>{amount}</span>
                </label>
              ))}
            </fieldset>
            <h3>Paytable</h3>
            <div className="quiz-ladder" aria-label="Credit payouts">
              {quizLadder.map((row) => (
                <div key={row.correct}>
                  <span>
                    {row.correct === 0 ? '0–4 right' : row.correct + ' right'}
                  </span>
                  <strong>{format.format(quizPayout(bet, row.correct))}</strong>
                  <small>credits</small>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="quiz-primary"
              onClick={start}
              disabled={busy || blocked || !view.availableBets.includes(bet)}
            >
              {busy
                ? 'Loading…'
                : (finished ? 'Play again' : 'Start quiz') +
                  ' · ' +
                  bet +
                  ' ' +
                  walletName}
            </button>
            {!view.availableBets.includes(bet) && (
              <p role="status">
                {view.balanceUnits < bet * 100
                  ? 'You need ' + bet + ' ' + walletName + ' to play.'
                  : 'The quiz cannot accept a new entry right now.'}
              </p>
            )}
          </>
        )}

        {active && question && (
          <>
            <div className="quiz-question-header">
              <span>{question.category}</span>
              <span>Bet {run.bet}</span>
              {run.phase === 'question' && (
                <strong className={seconds <= 5 ? 'quiz-low' : ''}>
                  {seconds}s
                </strong>
              )}
            </div>
            {run.phase === 'question' && (
              <div className="quiz-timer" aria-hidden="true">
                <span
                  className={seconds <= 5 ? 'quiz-low' : ''}
                  style={{
                    width: Math.min(100, remaining / (quizTiming * 10)) + '%',
                  }}
                />
              </div>
            )}
            <h2>{question.prompt}</h2>
            <div className="quiz-options">
              {question.options.map((text, index) => {
                const verdict =
                  run.feedback?.correctOption === index
                    ? 'correct'
                    : run.feedback?.selected === index
                      ? 'miss'
                      : undefined;
                return (
                  <button
                    type="button"
                    key={index}
                    data-verdict={verdict}
                    disabled={
                      busy ||
                      blocked ||
                      leaving ||
                      seconds === 0 ||
                      run.phase !== 'question'
                    }
                    onClick={() => answer(index)}
                  >
                    <span className="quiz-key" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span>{text}</span>
                    {verdict && (
                      <span className="quiz-verdict">
                        {verdict === 'correct' ? 'Correct' : 'Your answer'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {run.feedback && (
              <div className="quiz-feedback">
                <strong role="status">
                  {run.feedback.correct
                    ? 'Correct!'
                    : run.feedback.selected === null
                      ? 'Time’s up'
                      : 'Missed!'}
                </strong>
                <button
                  type="button"
                  className="quiz-primary"
                  disabled={busy || blocked || leaving}
                  onClick={() =>
                    void action({
                      action: 'next',
                      id: run.id,
                      index: run.index,
                    })
                  }
                >
                  Next question
                </button>
              </div>
            )}
            {leaving ? (
              <div className="quiz-feedback">
                <p>End this round and forfeit the entry?</p>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void action({ action: 'leave', id: run.id })}
                >
                  End round
                </button>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => setLeaving(false)}
                >
                  Keep playing
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="arcade-link quiz-quit"
                disabled={busy || blocked}
                onClick={() => setLeaving(true)}
              >
                Leave round
              </button>
            )}
          </>
        )}

        {notice && (
          <div className="quiz-feedback">
            <p role="status">{notice}</p>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void action()}
            >
              Refresh round
            </button>
          </div>
        )}
      </div>
      <details className="panel">
        <summary>Rules and paytable</summary>
        <p>
          Choose a wager and answer {quizRounds} questions. You have{' '}
          {quizTiming} seconds for each answer. Time-outs count as wrong.
          Leaving forfeits the entry.
        </p>
        <p>
          {quizLadder
            .map(
              (row) =>
                (row.correct || '0–4') +
                ' correct: ' +
                format.format(
                  quizPayout(active && run ? run.bet : bet, row.correct),
                ) +
                ' Credits',
            )
            .join(' · ')}
          . Payouts include the original entry where recovered.
        </p>
      </details>
    </section>
  );
}
