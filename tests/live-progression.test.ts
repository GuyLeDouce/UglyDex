import { expect, it, vi } from 'vitest';
import { liveProgression } from '../src/server/live-progression';
import { processProgression } from '../src/server/progression-engine';
vi.mock('../src/server/progression-engine', () => ({
  processProgression: vi.fn(),
}));
const batch = vi.mocked(processProgression);
it.each([0, 5, 20])(
  'reserves collector capacity and gives remaining slots to Squigs for %i holders',
  async (n) => {
    batch.mockClear();
    const stop = () => false;
    batch
      .mockResolvedValueOnce({
        processed: n ? n - 1 : 0,
        failed: 0,
        deferred: n ? 1 : 0,
      })
      .mockResolvedValueOnce({ processed: 50 - n, failed: 0, deferred: 0 });
    expect(await liveProgression(stop)).toEqual({
      processed: n ? 49 : 50,
      deferred: n ? 1 : 0,
      failed: 0,
    });
    expect(batch).toHaveBeenNthCalledWith(1, 20, stop, 'COLLECTOR');
    expect(batch).toHaveBeenNthCalledWith(2, 50 - n, stop, 'SQUIG');
  },
);
it('reports failures without starting a second batch', async () => {
  batch.mockClear();
  batch.mockResolvedValueOnce({ processed: 2, failed: 1, deferred: 0 });
  expect((await liveProgression(() => false)).failed).toBe(1);
  expect(batch).toHaveBeenCalledTimes(1);
});
