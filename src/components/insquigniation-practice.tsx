'use client';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeDto, PracticeQuestion } from '@/domain/arcade-contract';

type Phase =
  'loading' | 'unavailable' | 'idle' | 'question' | 'feedback' | 'ended';
const base = '/api/arcade/insquigniation/practice/';
const art = (key: string) => `/arcade/office/${key}.webp`;

async function call(path: string, body?: unknown): Promise<PracticeDto> {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as PracticeDto;
}

export function InsquigniationPractice({ available }: { available: boolean }) {
  const [phase, setPhase] = useState<Phase>(
    available ? 'loading' : 'unavailable',
  );
  const [data, setData] = useState<PracticeDto | null>(null);
  const [question, setQuestion] = useState<PracticeQuestion | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false); // serializes double clicks and timeout races
  const run = data?.run ?? null;

  const apply = useCallback((next: PracticeDto, to?: Phase) => {
    setData(next);
    const q = next.run?.question ?? null;
    setQuestion(q);
    if (to) return setPhase(to);
    setPhase(next.final || !next.run ? 'ended' : q ? 'question' : 'feedback');
  }, []);

  const act = useCallback(
    async (fn: () => Promise<PracticeDto>, to?: (d: PracticeDto) => Phase) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      setError('');
      try {
        const next = await fn();
        apply(next, to?.(next));
      } catch {
        setError('The practice service did not answer. Nothing was saved.');
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [apply],
  );

  useEffect(() => {
    if (!available) return;
    let live = true;
    call('active')
      .then((d) => {
        if (!live) return;
        if (d.run && d.run.status === 'active') apply(d);
        else setPhase('idle');
      })
      .catch(() => live && setPhase('unavailable'));
    return () => {
      live = false;
    };
  }, [available, apply]);

  const answer = useCallback(
    (selected: string | null) => {
      if (!run || !question) return;
      void act(
        () =>
          call('choice', {
            runId: run.runId,
            questionId: question.id,
            selectedOptionId: selected,
          }),
        (d) => (d.final ? 'ended' : 'feedback'),
      );
    },
    [act, run, question],
  );

  // Countdown. The server enforces the deadline; this only shows it.
  useEffect(() => {
    if (phase !== 'question' || !question?.expiresAt) return;
    const end = Date.parse(question.expiresAt);
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) answer(null);
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [phase, question, answer]);

  const advance = (action: 'continue' | 'cashout' | 'abandon') =>
    run &&
    act(
      () => call('advance', { runId: run.runId, action }),
      (d) => (d.final || !d.run ? 'ended' : 'question'),
    );

  const fb = data?.feedback;
  const endArt =
    run?.status === 'out_of_dignity'
      ? 'gameOver'
      : run?.status === 'cashed_out'
        ? 'cashout'
        : run?.status === 'completed'
          ? 'fullClear'
          : 'practice';

  return (
    <section className="panel arcade-practice" aria-live="polite">
      <p className="arcade-banner" role="note">
        Practice only. Scores are not CHARM, have no value and cannot be
        redeemed. The reward game at the standalone site is unchanged.
      </p>
      {phase === 'loading' && <p>Opening the interview room…</p>}
      {phase === 'unavailable' && (
        <p role="status">
          Practice is unavailable because the Arcade service is not connected.
        </p>
      )}
      {phase === 'idle' && (
        <>
          <Image
            unoptimized
            src={art('practice')}
            alt=""
            width={640}
            height={360}
            className="arcade-scene"
          />
          <p>
            Fifteen questions, rising difficulty, a timer on each, and a little
            dignity to lose. Practice score only.
          </p>
          <button
            className="button primary"
            disabled={busy}
            onClick={() =>
              act(
                () => call('start', {}),
                (d) => (d.run?.question ? 'question' : 'idle'),
              )
            }
          >
            Start practice interview
          </button>
        </>
      )}
      {run && (phase === 'question' || phase === 'feedback') && (
        <p className="arcade-hud">
          Question{' '}
          {Math.min(
            run.currentIndex + (phase === 'question' ? 1 : 0),
            run.interviewLength,
          )}
          /{run.interviewLength} · Dignity {run.dignityRemaining} · Practice
          score {run.score}
          {phase === 'question' && left !== null && <> · {left}s</>}
        </p>
      )}
      {phase === 'question' && question && (
        <>
          <Image
            unoptimized
            src={art(question.imageKey)}
            alt=""
            width={640}
            height={360}
            className="arcade-scene"
          />
          <h2>
            {question.tierLabel}: {question.prompt}
          </h2>
          <p className="arcade-muted">{question.flavorText}</p>
          <div className="arcade-options">
            {question.options.map((o) => (
              <button
                key={o.id}
                className="button"
                disabled={busy}
                onClick={() => answer(o.id)}
              >
                {o.text}
              </button>
            ))}
          </div>
          <button
            className="arcade-link"
            disabled={busy}
            onClick={() => advance('abandon')}
          >
            Leave the interview
          </button>
        </>
      )}
      {phase === 'feedback' && fb && (
        <>
          <Image
            unoptimized
            src={art(
              fb.wasCorrect
                ? 'correct'
                : fb.dignityLost
                  ? 'dignityLost'
                  : 'wrong',
            )}
            alt=""
            width={640}
            height={360}
            className="arcade-scene"
          />
          <h2>{fb.roast}</h2>
          <p>{fb.explanation}</p>
          {!fb.wasCorrect && <p>Correct answer: {fb.correctAnswerText}</p>}
          <p>
            {fb.pointsAdded > 0 && (
              <strong>+{fb.pointsAdded} practice points </strong>
            )}
            {fb.dignityLost > 0 && <strong>-{fb.dignityLost} dignity</strong>}
          </p>
          <div className="arcade-controls">
            <button
              className="button primary"
              disabled={busy}
              onClick={() => advance('continue')}
            >
              Next question
            </button>
            {data?.cashoutAvailable && (
              <button
                className="button"
                disabled={busy}
                onClick={() => advance('cashout')}
              >
                Bank {run?.score} practice points and leave
              </button>
            )}
          </div>
        </>
      )}
      {phase === 'ended' && (
        <>
          <Image
            unoptimized
            src={art(endArt)}
            alt=""
            width={640}
            height={360}
            className="arcade-scene"
          />
          <h2>{run?.rankTitle || 'Interview over'}</h2>
          {data?.endCopy && <p>{data.endCopy}</p>}
          {run && (
            <p>
              Practice score {run.finalScore || run.score}. Not CHARM, no
              payout.
            </p>
          )}
          <button
            className="button primary"
            onClick={() => {
              setData(null);
              setQuestion(null);
              setPhase('idle');
            }}
          >
            Back to start
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
