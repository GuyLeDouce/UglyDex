import { machineChannel, postLink } from '@/domain/machine-share';
import { useEffect, useRef, useState } from 'react';
import { cardPng, drawCard } from './scorecard';
import { shareText, type WeekScore } from './weekly';

export function WeekCard({
  score,
  title,
  profile,
  credit,
  close,
}: {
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
  const [tag, setTag] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [posted, setPosted] = useState(false);
  const submitting = useRef(false);
  const text = shareText(score);
  const link = postLink(url);
  const week = score.week;
  useEffect(() => {
    if (score.shared) return;
    const controller = new AbortController();
    fetch('/api/admin/machine/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'prepare', week, profile }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.tag) setTag(data.tag);
        else setError(data.error || 'Bonus unavailable.');
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError('Bonus unavailable. Reopen to retry.');
      });
    return () => controller.abort();
  }, [week, profile, score.shared]);
  async function publish() {
    if (submitting.current || !link || !tag) return;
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
        Weekly winnings
        <button
          aria-label="Close weekly winnings"
          className="mxclose"
          disabled={busy}
          onClick={close}
        >
          ×
        </button>
      </header>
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
        {tag || score.shared || error ? (
          <a
            href={
              'https://x.com/intent/tweet?' +
              new URLSearchParams({ text: tag ? text + ' · ' + tag : text })
            }
            onClick={() => setPosted(true)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Share on X ↗
          </a>
        ) : (
          <span>Preparing X…</span>
        )}
      </div>
      {png && (
        <p>Download the card first, then attach it to your draft on X.</p>
      )}
      {score.shared ? (
        <p>UglyBot shared your post. Bonus spin claimed.</p>
      ) : (
        tag && (
          <details open={posted} className="weekClaim">
            <summary>Share your post in Discord · +1 free spin</summary>
            <p>
              Keep {tag} in your public post. One simulated Collector spin per
              demo profile each week.
            </p>
            <label>
              Your X post link
              <input
                type="url"
                value={url}
                disabled={busy}
                placeholder="https://x.com/name/status/…"
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError('');
                }}
              />
            </label>
            {url && !link && <p>Paste a direct X or Twitter status link.</p>}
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
        )
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
