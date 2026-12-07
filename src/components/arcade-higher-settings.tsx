'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { HigherSettings } from '@/domain/arcade-higher';

export function ArcadeHigherSettings({
  settings,
}: {
  settings: HigherSettings;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const response = await fetch('/api/arcade/higher/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: values.has('enabled'),
          real: values.has('real'),
          practice: values.has('practice'),
          entries: String(values.get('entries'))
            .split(',')
            .map((part) => Number(part.trim())),
          entryLimit: Number(values.get('entryLimit')),
          payoutLimit: Number(values.get('payoutLimit')),
          predictions: Number(values.get('predictions')),
          targetBps: Math.round(Number(values.get('return')) * 100),
        }),
      });
      const result = await response.json();
      setStatus(response.ok ? 'Saved for new rounds.' : result.error);
      if (response.ok) router.refresh();
    } catch {
      setStatus('Settings could not be confirmed. Reload to check.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel" onSubmit={submit}>
      <fieldset disabled={busy}>
        <legend>New rounds</legend>
        <label>
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={settings.enabled}
          />{' '}
          Accept entries
        </label>
        <label>
          <input
            type="checkbox"
            name="practice"
            defaultChecked={settings.practice}
          />{' '}
          Practice
        </label>
        <label>
          <input type="checkbox" name="real" defaultChecked={settings.real} />{' '}
          Enable Real Credits
        </label>
        <label>
          Entry options, comma separated{' '}
          <input
            required
            name="entries"
            defaultValue={settings.entries.join(', ')}
          />
        </label>
        <label>
          Max entry{' '}
          <input
            required
            name="entryLimit"
            type="number"
            min={1}
            max={1000}
            defaultValue={settings.entryLimit}
          />
        </label>
        <label>
          Max payout{' '}
          <input
            required
            name="payoutLimit"
            type="number"
            min={2}
            max={99000000}
            defaultValue={settings.payoutLimit}
          />
        </label>
        <label>
          Prediction limit{' '}
          <input
            required
            name="predictions"
            type="number"
            min={1}
            max={20}
            defaultValue={settings.predictions}
          />
        </label>
        <label>
          Target return (%){' '}
          <input
            required
            name="return"
            type="number"
            min={50}
            max={100}
            step=".01"
            defaultValue={settings.targetBps / 100}
          />
        </label>
        <button className="button" type="submit">
          Save settings
        </button>
      </fieldset>
      {status && <p role="status">{status}</p>}
    </form>
  );
}
