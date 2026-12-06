'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  minefieldSettings,
  type MinefieldSettings,
} from '@/domain/arcade-minefield';

export function ArcadeMinefieldSettings({
  initial,
}: {
  initial: MinefieldSettings;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const list = (name: string) =>
      String(values.get(name))
        .split(',')
        .map((value) => Number(value.trim()));
    const input = minefieldSettings.safeParse({
      enabled: values.has('enabled'),
      real: values.has('real'),
      practice: values.has('practice'),
      entries: list('entries'),
      hazards: list('hazards'),
      entryLimit: Number(values.get('entryLimit')),
      payoutLimit: Number(values.get('payoutLimit')),
      dailyEntryLimit: Number(values.get('dailyEntryLimit')),
      targetBps: Math.round(Number(values.get('target')) * 100),
    });
    if (!input.success) {
      setNotice(input.error.issues[0]?.message ?? 'Review the settings.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch('/api/arcade/minefield/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input.data),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error ?? 'Settings could not be saved.');
      setNotice('Saved. Existing rounds use their original settings.');
      router.refresh();
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Settings could not be confirmed.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel" onSubmit={save}>
      <h2>New round settings</h2>
      <fieldset disabled={busy}>
        <legend>Availability</legend>
        <label>
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={initial.enabled}
          />{' '}
          Accept new rounds
        </label>
        <label>
          <input type="checkbox" name="real" defaultChecked={initial.real} />{' '}
          Real Credits for the Arcade admin
        </label>
        <label>
          <input
            type="checkbox"
            name="practice"
            defaultChecked={initial.practice}
          />{' '}
          Practice
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Bet and payout limits</legend>
        <label>
          Entry amounts, comma separated{' '}
          <input
            name="entries"
            required
            defaultValue={initial.entries.join(', ')}
          />
        </label>
        <label>
          Mysterious One portal counts, comma separated{' '}
          <input
            name="hazards"
            required
            defaultValue={initial.hazards.join(', ')}
          />
        </label>
        <label>
          Maximum entry{' '}
          <input
            name="entryLimit"
            type="number"
            min="1"
            max="1000"
            required
            defaultValue={initial.entryLimit}
          />
        </label>
        <label>
          Maximum full-board payout{' '}
          <input
            name="payoutLimit"
            type="number"
            min="1"
            max="99000000"
            required
            defaultValue={initial.payoutLimit}
          />
        </label>
        <label>
          Daily entry limit per mode{' '}
          <input
            name="dailyEntryLimit"
            type="number"
            min="1"
            max="100000"
            required
            defaultValue={initial.dailyEntryLimit}
          />
        </label>
        <label>
          Target return (%){' '}
          <input
            name="target"
            type="number"
            min="50"
            max="100"
            step="0.01"
            required
            defaultValue={initial.targetBps / 100}
          />
        </label>
      </fieldset>
      <button className="button" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
