'use client';
import Image from 'next/image';
import { useState, useRef, useEffect, useSyncExternalStore } from 'react';

const subscribe = () => () => {};
export function ProfileShare({
  url,
  name,
  poster,
  owner,
  challenge,
  initialOpen,
}: {
  url: string;
  name: string;
  poster: string;
  owner: boolean;
  challenge: boolean;
  initialOpen: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(initialOpen);
  const nativeShare = useSyncExternalStore(
    subscribe,
    () => typeof navigator.share === 'function',
    () => false,
  );
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  const text = challenge
    ? 'Can you spot the ugliest Squig in ' +
      (owner ? 'my' : name + '’s') +
      ' lineup?'
    : 'Check out ' +
      (owner ? 'my' : name + '’s') +
      ' Squigs collection on UglyDex.';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setMessage('Profile link copied.');
    } catch {
      setMessage(url);
    }
  };
  return (
    <div className="ex-share">
      <button
        type="button"
        className="button primary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {owner ? 'Share my profile' : 'Share profile'} ↗
      </button>
      <dialog
        ref={dialog}
        className="ex-poster"
        aria-labelledby="poster-title"
        onClose={() => {
          setOpen(false);
          setMessage('');
          setFailed(false);
        }}
      >
        <div className="ex-poster-head">
          <h2 id="poster-title">Share {owner ? 'my' : name + '’s'} profile</h2>
          <button
            type="button"
            aria-label="Close share preview"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        {open && !failed && (
          <Image
            unoptimized
            loading="eager"
            src={poster}
            width={1200}
            height={630}
            alt={name + '’s public profile preview'}
            onError={() => setFailed(true)}
          />
        )}
        {failed && <p>Preview unavailable. You can still share the link.</p>}
        <p>{text}</p>
        <div className="ex-poster-actions">
          <button type="button" onClick={copy}>
            Copy profile link
          </button>
          <a
            href={
              'https://twitter.com/intent/tweet?' +
              new URLSearchParams({ text, url })
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            Post on X ↗
          </a>
          {nativeShare && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.share({
                    title: name + ' | UglyDex',
                    text,
                    url,
                  });
                } catch (e) {
                  if (!(e instanceof Error && e.name === 'AbortError'))
                    await copy();
                }
              }}
            >
              Share to apps
            </button>
          )}
          {!failed && (
            <a download href={poster + '&download=1'}>
              Download PNG ↓
            </a>
          )}
        </div>
        <span role="status">{message}</span>
      </dialog>
    </div>
  );
}
