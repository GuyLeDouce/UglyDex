'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeDto } from '@/domain/arcade-contract';
import {
  interviewClock,
  interviewPhase,
  type InterviewPhase,
} from '@/domain/insquigniation-view';

const base = '/api/arcade/insquigniation/practice/';
const art = (key: string) => `/arcade/office/${key}.webp`;
const fmt = (n: number) => n.toLocaleString('en-US');

async function call(path: string, body?: unknown): Promise<PracticeDto> {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  const data = (await res.json()) as PracticeDto;
  if (data.practice !== true || data.nonRedeemable !== true)
    throw new Error('Unexpected practice response');
  return data;
}

export function InsquigniationPractice({ available }: { available: boolean }) {
  const [phase, setPhase] = useState<InterviewPhase>(
    available ? 'loading' : 'unavailable',
  );
  const [data, setData] = useState<PracticeDto | null>(null);
  const [clock, setClock] = useState<ReturnType<typeof interviewClock>>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const timeoutAttempt = useRef('');
  const run = data?.run ?? null;
  const question = run?.question ?? null;
  const fb = data?.feedback;

  const apply = useCallback((next: PracticeDto) => {
    setData(next);
    setClock(
      next.run?.question ? interviewClock(next.run.question, Date.now()) : null,
    );
    setPhase(interviewPhase(next));
  }, []);

  const reload = useCallback(async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      apply(await call('active'));
    } catch {
      setPhase('unavailable');
      setError('The interview service is not responding. Try reconnecting.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, [apply]);

  useEffect(() => {
    if (!available) return;
    let live = true;
    call('active')
      .then((next) => {
        if (live) apply(next);
      })
      .catch(() => {
        if (live) setPhase('unavailable');
      });
    return () => {
      live = false;
    };
  }, [available, apply]);

  const act = useCallback(
    async (path: string, body: unknown) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      setError('');
      try {
        apply(await call(path, body));
      } catch {
        // A failed response is not proof that the server rejected the action.
        // Reconcile with the authoritative run, never blindly repeat a write.
        try {
          const recovered = await call('active');
          apply(recovered);
          setError(
            recovered.run
              ? 'Connection interrupted. The current interview has been recovered.'
              : 'No active interview was found. The last result could not be confirmed.',
          );
        } catch {
          setPhase('unavailable');
          setError(
            'Could not confirm the last action. Reconnect before continuing.',
          );
        }
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [apply],
  );

  const answer = useCallback(
    (selectedOptionId: string | null) => {
      if (phase !== 'question' || !run || !question || lock.current) return;
      void act('choice', {
        runId: run.runId,
        questionId: question.id,
        selectedOptionId,
      });
    },
    [act, phase, run, question],
  );

  // One automatic timeout submission per question, even after a network error.
  // The server, not this countdown, decides whether the answer was late.
  useEffect(() => {
    if (phase !== 'question' || !run || !question?.expiresAt) return;
    const key = run.runId + ':' + question.id;
    const tick = () => {
      const next = interviewClock(question, Date.now());
      setClock(next);
      if (next?.expired && !lock.current && timeoutAttempt.current !== key) {
        timeoutAttempt.current = key;
        answer(null);
      }
    };
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [phase, run, question, answer]);

  const advance = (action: 'continue' | 'cashout' | 'abandon') => {
    if (run) void act('advance', { runId: run.runId, action });
  };

  const showFinal = () => setPhase('ended');
  const start = () => void act('start', {});
  const endArt =
    run?.status === 'out_of_dignity'
      ? 'gameOver'
      : run?.status === 'cashed_out'
        ? 'cashout'
        : run?.status === 'completed'
          ? 'fullClear'
          : 'practice';
  const scene =
    phase === 'question' && question
      ? question.imageKey
      : phase === 'feedback'
        ? data?.cashoutAvailable
          ? 'cashout'
          : fb?.wasCorrect
            ? 'correct'
            : fb?.dignityLost
              ? 'dignityLost'
              : 'activeInterview'
        : phase === 'ended'
          ? endArt
          : 'practice';
  const badge =
    phase === 'question'
      ? question?.tierLabel
      : phase === 'feedback'
        ? data?.cashoutAvailable
          ? 'Checkpoint'
          : fb?.timedOut
            ? 'Too slow'
            : fb?.wasCorrect
              ? 'Ugly verified'
              : fb
                ? 'Pretty energy detected'
                : 'Interview resumed'
        : phase === 'ended'
          ? run?.resultType || 'Interview complete'
          : 'Applicant intake';

  return (
    <section className="interview-stage" aria-label="InSquigniation interview">
      <div className="interview-scene">
        <Image
          unoptimized
          src={art(scene)}
          alt=""
          width={1280}
          height={720}
          className="interview-art"
        />
        <span className="interview-badge">{badge}</span>
      </div>

      {run && (
        <div className="interview-hud" aria-label="Interview statistics">
          <div>
            <small>Question</small>
            <strong>
              {Math.min(
                run.currentIndex + (phase === 'question' ? 1 : 0),
                run.interviewLength,
              )}
              /{run.interviewLength}
            </strong>
          </div>
          <div>
            <small>Dignity</small>
            <strong>
              {run.dignityRemaining}/{run.dignityStart}
            </strong>
          </div>
          <div>
            <small>Practice score</small>
            <strong>{fmt(run.score)}</strong>
          </div>
          <div>
            <small>Timer</small>
            <strong
              className={clock && clock.seconds <= 5 ? 'interview-low' : ''}
            >
              {phase === 'question' && clock ? clock.seconds + 's' : '—'}
            </strong>
          </div>
        </div>
      )}

      <div className="interview-console">
        <p className="interview-kicker">UGLY LABS · NON-REDEEMABLE PRACTICE</p>
        {phase === 'loading' && <h2>Opening the interview room…</h2>}
        {phase === 'unavailable' && (
          <>
            <h2>Interview unavailable</h2>
            <p>
              Reconnect to check your current interview before starting again.
            </p>
            <button
              className="interview-primary"
              disabled={busy || !available}
              onClick={reload}
            >
              Reconnect
            </button>
          </>
        )}
        {phase === 'idle' && (
          <>
            <p className="interview-kicker">APPLICANT FILE / 001</p>
            <h2>InSquignito&apos;s Ugly Interview</h2>
            <p>Prove that you&apos;re ugly enough to survive the interview.</p>
            <dl className="interview-brief">
              <div>
                <dt>Difficulty</dt>
                <dd>Five escalating tiers</dd>
              </div>
              <div>
                <dt>Score</dt>
                <dd>Practice points only</dd>
              </div>
              <div>
                <dt>Identity</dt>
                <dd>Verified UglyDex owner</dd>
              </div>
            </dl>
            <button
              className="interview-primary"
              disabled={busy}
              onClick={start}
            >
              {busy ? 'Opening file…' : 'Start practice interview'}
            </button>
          </>
        )}
        {phase === 'question' && question && (
          <>
            <div className="interview-question-meta">
              <span>{question.tierLabel}</span>
              <span>{question.category}</span>
              <strong>
                +{fmt(clock?.points ?? question.rewardPoints)} pts
              </strong>
            </div>
            {clock && (
              <div className="interview-timer-track" aria-hidden="true">
                <div
                  className={clock.seconds <= 5 ? 'interview-timer-low' : ''}
                  style={{ width: clock.percent + '%' }}
                />
              </div>
            )}
            <h2>{question.prompt}</h2>
            {question.flavorText && <p>{question.flavorText}</p>}
            <div className="interview-answers">
              {question.options.map((option) => (
                <button
                  key={option.id}
                  disabled={busy || clock?.seconds === 0}
                  onClick={() => answer(option.id)}
                >
                  <span>{option.id.toUpperCase()}</span>
                  <strong>{option.text}</strong>
                </button>
              ))}
            </div>
            {clock?.expired && (
              <button
                className="interview-primary"
                disabled={busy}
                onClick={() => answer(null)}
              >
                Resolve expired question
              </button>
            )}
          </>
        )}
        {phase === 'feedback' && (
          <>
            {fb ? (
              <>
                <p
                  className={
                    'interview-stamp ' +
                    (fb.wasCorrect ? 'interview-good' : 'interview-bad')
                  }
                >
                  {fb.wasCorrect
                    ? 'CORRECT'
                    : fb.timedOut
                      ? 'TIME EXPIRED'
                      : 'INCORRECT'}
                </p>
                <h2>{fb.roast}</h2>
                <p>{fb.explanation}</p>
                <p>
                  Correct answer: <strong>{fb.correctAnswerText}</strong>
                </p>
                <p className="interview-delta">
                  {fb.pointsAdded > 0 && (
                    <strong>+{fmt(fb.pointsAdded)} practice points</strong>
                  )}
                  {fb.dignityLost > 0 && (
                    <strong className="interview-bad">
                      −{fb.dignityLost} dignity
                    </strong>
                  )}
                </p>
              </>
            ) : (
              <>
                <h2>Interview checkpoint recovered</h2>
                <p>
                  Your previous answer has already been processed. Continue from
                  your saved in-session checkpoint.
                </p>
              </>
            )}
            <button
              className="interview-primary"
              disabled={busy}
              onClick={() =>
                data?.final || run?.status !== 'active'
                  ? showFinal()
                  : advance('continue')
              }
            >
              {data?.final || run?.status !== 'active'
                ? 'View stamped file'
                : 'Next question'}
            </button>
            {data?.cashoutAvailable && run?.status === 'active' && (
              <button
                className="interview-secondary"
                disabled={busy}
                onClick={() => advance('cashout')}
              >
                End interview with {fmt(run.score)} practice points
              </button>
            )}
          </>
        )}
        {phase === 'ended' && run && (
          <>
            <p className="interview-stamp">
              {run.resultType || 'INTERVIEW COMPLETE'}
            </p>
            <h2>{run.rankTitle || 'Interview over'}</h2>
            {data?.endCopy && <p>{data.endCopy}</p>}
            <dl className="interview-brief">
              <div>
                <dt>Final practice score</dt>
                <dd>{fmt(run.finalScore)}</dd>
              </div>
              <div>
                <dt>Correct</dt>
                <dd>{run.correctCount}</dd>
              </div>
              <div>
                <dt>Incorrect</dt>
                <dd>{run.wrongCount}</dd>
              </div>
            </dl>
            <button
              className="interview-primary"
              disabled={busy}
              onClick={start}
            >
              Practice again
            </button>
            <button
              className="interview-secondary"
              onClick={() => {
                setData(null);
                setClock(null);
                setPhase('idle');
                setError('');
              }}
            >
              Return to menu
            </button>
          </>
        )}
        {(phase === 'question' || phase === 'feedback') &&
          run?.status === 'active' && (
            <button
              className="interview-secondary"
              disabled={busy}
              onClick={() => advance('abandon')}
            >
              Leave interview
            </button>
          )}
        {error && (
          <p role="alert" className="interview-error">
            {error}
          </p>
        )}
        {busy && <p role="status">Processing applicant file…</p>}
        <p className="interview-note">
          Practice scores have no value. No CHARM, prizes or payouts. Active
          interviews are held in the Arcade service and may be lost on restart.
        </p>
      </div>
    </section>
  );
}
