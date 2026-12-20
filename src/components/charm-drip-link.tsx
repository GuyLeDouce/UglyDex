'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function CharmDripLink({
  onboarding = false,
}: {
  onboarding?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');

  const [manual, setManual] = useState(false);
  async function link(dripUserId?: string) {
    if (busy) return;
    setBusy(true);
    setMessage('');

    try {
      const response = await fetch('/api/charm/link', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          dripUserId === undefined ? { automatic: true } : { dripUserId },
        ),
      });
      const result = (await response.json()) as {
        next?: string;
        linked?: boolean;
        balanceAvailable?: boolean;
        error?: string;
      };
      if (response.ok && result.linked) {
        setMessage(
          result.balanceAvailable
            ? 'DRIP account verified. Your balance has been updated.'
            : 'DRIP account verified, but it did not return a $CHARM balance.',
        );
        setManual(false);
        if (onboarding && result.next) router.replace(result.next);
        router.refresh();
      } else {
        if (response.status === 403) setManual(true);
        setMessage(
          result.error ?? 'DRIP verification is temporarily unavailable.',
        );
      }
    } catch {
      setMessage('DRIP verification is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel drip-link-panel">
      {!onboarding && <h2>Link your DRIP account</h2>}
      <p>
        Use your connected Discord and verified wallet to find your $CHARM
        account.
      </p>
      <button
        type="button"
        className="button primary"
        disabled={busy}
        onClick={() => void link()}
      >
        {busy ? 'Checking…' : 'Find and link my DRIP account'}
      </button>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <button
        type="button"
        className="button"
        disabled={busy}
        aria-expanded={manual}
        onClick={() => setManual(!manual)}
      >
        {manual ? 'Hide manual entry' : 'Enter my DRIP ID instead'}
      </button>
      {manual && (
        <>
          <p>
            Run <code>/mydrip</code> in the{' '}
            <a
              href="https://squigs.io/discord"
              target="_blank"
              rel="noreferrer"
            >
              Squigs Discord
            </a>{' '}
            using the Discord account connected here. Paste the ID from your
            private reply.
          </p>
          <form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              void link(
                String(
                  new FormData(event.currentTarget).get('dripUserId') ?? '',
                ).trim(),
              );
            }}
          >
            <label>
              DRIP user ID
              <input
                name="dripUserId"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={64}
                required
              />
            </label>
            <button disabled={busy} type="submit">
              Verify and link
            </button>
          </form>
        </>
      )}
    </section>
  );
}
