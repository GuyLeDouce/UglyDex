import { machineChannel, postLink } from '@/domain/machine-share';
import { useEffect, useRef, useState } from 'react';
import { cardPng, drawCard } from './scorecard';
import { shareText, tweetGallery, tweetText, type WeekScore } from './weekly';

export function WeekCard({
  complete,
  score,
  title,
  profile,
  credit,
  close,
}: {
  complete: boolean;
  score: WeekScore;
  title: string;
  profile: number;
  credit: () => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [png, setPng] = useState('');
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [posted, setPosted] = useState(false);
  const submitting = useRef(false);
  const [offset, setOffset] = useState(0);
  const text = shareText(score);
  const draft = tweetText(score, profile, offset);
  const link = postLink(url);
  const week = score.week;
  async function publish() {
    if (!complete || submitting.current || !link || score.shared) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/admin/machine/share', {
        method: 'POST',
        signal: AbortSignal.timeout(28000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'publish',
          channel: machineChannel,
          url: link.url,
          week,
          profile,
        }),
      });
      const data = await r.json();
      if (r.ok && data.sent) {
        credit();
        return;
      }
      setError(data.error || 'Could not confirm delivery.');
    } catch {
      setError('Could not confirm delivery. Check Discord.');
    }
    submitting.current = false;
    setBusy(false);
  }

  useEffect(() => {
    const modal = dialog.current!;
    const surface = canvas.current!;
    let active = true;
    modal.showModal();
    drawCard(surface, score, title)
      .then(() => cardPng(surface))
      .then((url) => {
        if (active) setPng(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      modal.close();
    };
  }, [score, title]);
  return (
    <dialog
      ref={dialog}
      className="mxpanel weekCard"
      aria-label="Weekly winnings"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        {complete ? 'Weekly winnings' : 'Winnings so far'}
        <button
          aria-label="Close weekly winnings"
          className="mxclose"
          disabled={busy}
          onClick={close}
        >
          ×
        </button>
      </header>
      {!complete && (
        <p className="weekProgress">
          {score.paid + score.free === 0
            ? 'No Collector spins yet.'
            : 'Collector spins only.'}{' '}
          Finish your weekly Collector and free spins to unlock sharing.
        </p>
      )}
      <canvas
        role="img"
        aria-label={text}
        ref={canvas}
        hidden={!png}
        width={1200}
        height={1200}
      />
      {!png && (
        <p role="status">
          {failed
            ? text + '\nImage unavailable. Reopen your recap to try again.'
            : 'Drawing your card…'}
        </p>
      )}
      <div className="weekActions">
        {png && (
          <a
            href={png}
            download={'Malformed-Machine-Week-' + score.week + '.png'}
          >
            Download PNG
          </a>
        )}

        {complete && (
          <a
            href={
              'https://x.com/intent/tweet?' +
              new URLSearchParams({ text: draft })
            }
            onClick={() => setPosted(true)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Share on X ↗
          </a>
        )}
      </div>
      {complete ? (
        <>
          {png && (
            <p>Download the card first, then attach it to your draft on X.</p>
          )}
          <details className="weekClaim">
            <summary>Preview X draft</summary>
            <p aria-live="polite">{draft}</p>
            <button
              className="mxcta"
              type="button"
              onClick={() => setOffset((n) => n + 1)}
            >
              Try another draft
            </button>
          </details>
          {score.shared ? (
            <p>UglyBot shared your link. Bonus spin claimed.</p>
          ) : (
            <details open={posted} className="weekClaim">
              <summary>Share your X link in Discord · +1 free spin</summary>
              <p>
                Paste an X link to earn one simulated Collector spin per demo
                profile each week.
              </p>
              <label>
                Your X link
                <input
                  type="url"
                  maxLength={512}
                  value={url}
                  disabled={busy}
                  placeholder="https://x.com/name/status/…"
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setError('');
                  }}
                />
              </label>
              {url && !link && (
                <p>Use an https://x.com or https://twitter.com link.</p>
              )}
              <p>
                UglyBot will post this link in the real Discord channel{' '}
                <b>{machineChannel}</b>.
              </p>
              <button
                className="mxcta"
                disabled={!link || busy}
                onClick={publish}
              >
                {busy ? 'Checking delivery…' : 'Post to Discord & claim spin'}
              </button>
            </details>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <button className="mxcta" onClick={close}>
          Back to machine
        </button>
      )}
    </dialog>
  );
}

function SampleCard({
  score,
  title,
  number,
}: {
  score: WeekScore;
  title: string;
  number: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [png, setPng] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const surface = canvas.current!;
    let active = true;
    drawCard(surface, score, title)
      .then(() => (active ? cardPng(surface) : ''))
      .then((url) => {
        if (active) setPng(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [score, title]);
  return (
    <div className="sampleArt">
      <canvas
        ref={canvas}
        role="img"
        aria-label={shareText(score)}
        width={1200}
        height={1200}
        hidden={!png}
      />
      {png ? (
        <a href={png} download={'Malformed-Machine-Sample-' + number + '.png'}>
          Download sample PNG
        </a>
      ) : (
        <p role="status">
          {failed
            ? shareText(score) + '\nImage unavailable.'
            : 'Drawing sample…'}
        </p>
      )}
    </div>
  );
}

export function TweetGallery({
  title,
  close,
}: {
  title: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const total = tweetGallery.length;
  const entry = tweetGallery[index];
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  function move(step: number) {
    setIndex((current) => (current + total + step) % total);
  }
  return (
    <dialog
      className="mxpanel weekCard tweetGallery"
      ref={dialog}
      aria-label="Tweet gallery"
      onCancel={close}
    >
      <header>
        Tweet gallery{' '}
        <button
          aria-label="Close tweet gallery"
          className="mxclose"
          onClick={close}
        >
          ×
        </button>
      </header>
      <div className="sampleNav">
        <button aria-label="Previous tweet" onClick={() => move(-1)}>
          ←
        </button>
        <select
          aria-label="Choose tweet and card"
          value={index}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {tweetGallery.map(({ label }, i) => (
            <option key={i} value={i}>
              {i + 1}/{total} · {label}
            </option>
          ))}
        </select>
        <button aria-label="Next tweet" onClick={() => move(1)}>
          →
        </button>
      </div>
      <div className="samplePair">
        <SampleCard
          key={index}
          score={entry.score}
          title={title}
          number={index + 1}
        />
        <div className="sampleDraft" aria-live="polite">
          <strong>
            Sample {index + 1} of {total} · {entry.label}
          </strong>
          <p>{entry.draft}</p>
        </div>
      </div>
      <small>Preview only · No spins used or posts sent</small>
    </dialog>
  );
}
