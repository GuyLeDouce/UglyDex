import { setTimeout as sleep } from 'node:timers/promises';
import { runArcadePrizes } from '../src/server/arcade-prizes';
import { errorCode, log } from '../src/server/log';
import { db } from '../src/server/db';

const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => stop.abort());
let reset = '';
try {
  while (!stop.signal.aborted) {
    let wait = 60000;
    try {
      const result = await runArcadePrizes();
      wait = result.wait;
      if (result.paid || reset !== result.reset.toISOString()) {
        reset = result.reset.toISOString();
        log('arcade.weekly_prizes', { nextReset: reset, paid: result.paid });
      }
    } catch (error) {
      log('arcade.prize_retry', { code: errorCode(error) });
    }
    await sleep(wait, undefined, { signal: stop.signal }).catch(() => {});
  }
} finally {
  await db().$disconnect();
}
