import { processProgression } from './progression-engine';

// A full token index refresh can otherwise put every holder behind thousands of Squigs.
// Keep FIFO within each subject type and retain the existing 50-job transaction budget.
export async function liveProgression(stop: () => boolean) {
  const holders = await processProgression(20, stop, 'COLLECTOR');
  if (stop() || holders.failed) return holders;
  const used = holders.processed + holders.deferred;
  const tokens = await processProgression(50 - used, stop, 'SQUIG');
  return {
    processed: holders.processed + tokens.processed,
    failed: tokens.failed,
    deferred: holders.deferred + tokens.deferred,
  };
}
