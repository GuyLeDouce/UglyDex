'use client';
import { useState } from 'react';

export function ProfileShare({ url, name }: { url: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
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
        className="button primary"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Share profile
      </button>
      {open && (
        <div className="ex-share-options">
          <button type="button" onClick={copy}>
            Copy profile link
          </button>
          <button
            type="button"
            onClick={async () => {
              if (!navigator.share) {
                await copy();
                return;
              }
              try {
                await navigator.share({ title: name + ' | UglyDex', url });
              } catch (e) {
                if (!(e instanceof Error && e.name === 'AbortError'))
                  setMessage(url);
              }
            }}
          >
            Share to apps
          </button>
          <a
            href={
              'https://twitter.com/intent/tweet?' +
              new URLSearchParams({
                text: name + '’s Squigs collection on UglyDex',
                url,
              })
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            Post on X ↗
          </a>
          <span role="status">{message}</span>
        </div>
      )}
    </div>
  );
}
