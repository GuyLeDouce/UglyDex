import { it, expect, vi } from 'vitest';
import { reserveSigned, settling, latencyCause } from '@/domain/agent72';
import { sample, fastest } from '@/server/agent-relay';
it('weights repeated delays but never prefers stale or failed RPCs', () => {
  const a = { host: 'slow', ok: true, block: 5, ms: 500 };
  sample(a, 0);
  const b = { ...a, host: 'steady', ms: 30 };
  expect(fastest([sample({ ...a, ms: 5 }, 10), b])).toBe('steady');
  expect(fastest([sample({ ...a, ms: 5 }, 1900000), b])).toBe('slow');
  expect(fastest([{ ...a, block: 6 }, b])).toBe('slow');
  expect(fastest([{ ...a, block: 6, ok: false }, b])).toBe('steady');
});
it('retries only settlement conflicts, never unknown failures or a stopped order', async () => {
  vi.useFakeTimers();
  try {
    const start = Date.now() / 1000 + 180;
    const notify = vi.fn();
    const submit = vi
      .fn()
      .mockRejectedValueOnce(Error(settling))
      .mockResolvedValue(true);
    const done = reserveSigned(submit, start, () => true, notify);
    await vi.advanceTimersByTimeAsync(5100);
    await done;
    expect(submit).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledOnce();
    const fail = vi.fn().mockRejectedValue(Error('nonce changed'));
    await expect(
      reserveSigned(fail, start, () => true, notify),
    ).rejects.toThrow('nonce changed');
    expect(fail).toHaveBeenCalledOnce();
    let active = true;
    const wait = vi.fn().mockRejectedValue(Error(settling));
    const stopped = expect(
      reserveSigned(
        wait,
        start,
        () => active,
        () => {
          active = false;
        },
      ),
    ).rejects.toThrow('stopped');
    await vi.advanceTimersByTimeAsync(5100);
    await stopped;
    expect(wait).toHaveBeenCalledOnce();
    await expect(
      reserveSigned(wait, Date.now() / 1000 + 6, () => true, notify),
    ).rejects.toThrow('Still settling');
  } finally {
    vi.useRealTimers();
  }
});
it('attributes parallel checks without summing overlapping times', () => {
  expect(latencyCause(2, { simulation: 110, terms: 100 }, 10, 1)).toBe(
    'simulation',
  );
  expect(latencyCause(120, { simulation: 110 }, 10, 1)).toBe('Worker wake');
});
