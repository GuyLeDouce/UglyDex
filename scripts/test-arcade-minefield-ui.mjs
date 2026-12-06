import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

const origin = 'https://minefield-fixture.local';
const tileImage = await readFile('public/arcade/minefield/mark.svg');
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { ArcadeMinefield } from './src/components/arcade-minefield';
  import { defaultSettings } from './src/domain/arcade-minefield';
  const initial = {
    settings: defaultSettings, blocked: null, available: true, balance: 600, revision: 1,
    remainingEntry: 2000, round: null, history: [],
    stats: { played: 0, escapes: 0, hits: 0, bestMultiplier: 0, mostSafe: 0, entered: 0, returned: 0 },
  };
  createRoot(document.getElementById('root')).render(
    <main className="minefield arcade-world">
      <header className="mine-header"><div className="mine-header-title"><img src="/arcade/minefield/mark.svg" width="58" height="58" alt="" /><div><h1>Squig Portal Hunt</h1><p>Find the Squigs. Get out before the Mysterious One finds you.</p></div></div></header>
      <ArcadeMinefield mode="practice" initial={initial} />
    </main>
  );
`;
const bundled = await build({
  stdin: { contents: fixture, resolveDir: process.cwd(), loader: 'tsx' },
  platform: 'browser',
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.__NEXT_IMAGE_OPTS': 'undefined' },
  plugins: [
    {
      name: 'next-image-fixture',
      setup(build) {
        // Use the real Next image component through an ESM wrapper for esbuild.
        build.onResolve({ filter: /^next\/image$/ }, () => ({
          path: 'next-image',
          namespace: 'fixture',
        }));
        build.onLoad({ filter: /^next-image$/, namespace: 'fixture' }, () => ({
          contents:
            "export { Image as default } from 'next/dist/client/image-component.js';",
          resolveDir: process.cwd(),
        }));
      },
    },
  ],
});
const browser = await chromium.launch({
  ...(process.env.ARCADE_TEST_CHROMIUM && {
    executablePath: process.env.ARCADE_TEST_CHROMIUM,
  }),
});
const settings = {
  enabled: true,
  real: true,
  practice: true,
  entries: [10, 25, 50, 100],
  hazards: [3, 5, 8, 10],
  entryLimit: 100,
  payoutLimit: 85_000_000,
  targetBps: 9500,
  dailyEntryLimit: 2000,
};
const stats = {
  played: 0,
  escapes: 0,
  hits: 0,
  bestMultiplier: 0,
  mostSafe: 0,
  entered: 0,
  returned: 0,
};
let balance = 600;
let round = null;
let closedBoard = null;
let mode = 'practice';
const actions = [];
const viewport = { width: 320, height: 800 };
const page = await browser.newPage({ viewport, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (error) => errors.push(error));
await page.route(origin + '/**', async (route) => {
  const { pathname } = new URL(route.request().url());
  if (pathname === '/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/arcade.css"><link rel="stylesheet" href="/minefield.css"><div id="root"></div><script src="/fixture.js"></script>',
    });
  if (pathname === '/fixture.js')
    return route.fulfill({
      contentType: 'application/javascript',
      body: bundled.outputFiles[0].text,
    });
  if (pathname === '/arcade.css')
    return route.fulfill({ path: 'src/app/arcade/arcade.css' });
  if (pathname === '/minefield.css')
    return route.fulfill({
      path: 'src/app/arcade/squig-portal-hunt/portal-hunt.css',
    });
  if (pathname.startsWith('/arcade/minefield/'))
    return route.fulfill({ path: 'public' + pathname });
  if (pathname.startsWith('/api/artwork/squigs/'))
    return route.fulfill({ contentType: 'image/svg+xml', body: tileImage });
  if (pathname === '/api/arcade/minefield') {
    if (route.request().method() === 'POST') {
      const command = route.request().postDataJSON();
      actions.push(command.action);
      if (command.action === 'start') {
        mode = command.mode;
        closedBoard = {
          nonce: '02'.repeat(32),
          hazards: [0, 1, 2, 3, 4],
          squigs: [{ index: 5, tokenId: 1, tier: 'epic' }],
        };
        round = {
          id: command.id,
          mode,
          status: 'ACTIVE',
          entry: command.entry,
          hazards: command.hazards,
          targetBps: 9500,
          opened: [],
          proof: null,
          payout: 0,
          next: [29.375, 32.375],
          rarity: true,
          discoveries: [],
          award: 0,
          commitment: createHash('sha256')
            .update(
              'minefield-v2|' +
                command.id +
                '|' +
                closedBoard.nonce +
                '|0,1,2,3,4|5:1:epic',
            )
            .digest('hex'),
          startedAt: '2026-12-06T22:00:00.000Z',
        };
        balance -= round.entry;
      } else if (command.action === 'dig') {
        round.opened.push(command.index);
        if (closedBoard.hazards.includes(command.index)) {
          round = {
            ...round,
            status: 'HAZARD',
            proof: closedBoard,
            payout: 0,
            next: null,
          };
        } else
          round = {
            ...round,
            payout: 30.75,
            next: [37.5, 41.25],
            discoveries: [{ ...closedBoard.squigs[0], added: 30.75 }],
          };
      } else if (command.action === 'cashout') {
        round = {
          ...round,
          status: 'CASHED_OUT',
          proof: closedBoard,
          award: 30.75,
          next: null,
        };
        balance += round.award;
        // The response is lost after the simulated server commits. The browser
        // must recover through GET and show the settled round without a resend.
        return route.abort();
      }
    }
    return route.fulfill({
      json: {
        settings,
        available: true,
        balance,
        remainingEntry: 2000,
        blocked: null,
        revision: 2,
        round,
        history: round ? [round] : [],
        stats,
      },
    });
  }
  return route.fulfill({ status: 404 });
});

try {
  await page.goto(origin);
  await page.getByRole('heading', { name: 'Squig Portal Hunt' }).waitFor();
  const portals = page.locator('.mine-board button');
  assert.equal(await portals.locator('.hunt-portal').count(), 25);
  assert.ok((await portals.allTextContents()).every((tile) => !tile.trim()));
  assert.equal(
    await portals
      .first()
      .locator('.hunt-portal')
      .evaluate((portal) => getComputedStyle(portal).animationName),
    'none',
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(
    await portals
      .first()
      .locator('.hunt-portal')
      .evaluate((portal) => getComputedStyle(portal).animationName),
    'hunt-portal-breathe',
  );
  await page.getByRole('button', { name: '25', exact: true }).click();
  await page.getByRole('button', { name: '5 Medium' }).click();
  const rules = page.getByText('How to play and what pays');
  await rules.click();
  const firstPayout = page.getByRole('region', {
    name: 'Portal Hunt payout table',
  });
  const common = firstPayout.getByRole('row', { name: /Common/ });
  assert.match(await common.textContent(), /55%29\.375\+4\.375/);
  assert.match(
    await firstPayout
      .getByRole('row', { name: /Mysterious One/ })
      .textContent(),
    /20% to get caught0-25/,
  );
  await rules.click();
  await page.getByRole('button', { name: 'Start hunt · 25 Credits' }).click();
  await page.getByRole('button', { name: 'Portal 6: closed' }).click();
  const squigTile = page.getByRole('button', {
    name: 'Portal 6: Epic Squig #1',
  });
  await squigTile.waitFor();
  await squigTile.locator('img').waitFor();
  await page.getByText('+30.75 Credits added to the cashout').waitFor();
  assert.equal(await page.locator('.mine-hazard-art').count(), 0);
  assert.equal(await portals.locator('.hunt-portal').count(), 24);
  await page.getByText('79.2%', { exact: true }).waitFor();
  await rules.click();
  await page
    .getByRole('heading', { name: 'What the next portal could pay' })
    .waitFor();
  await rules.click();
  await page.getByRole('button', { name: 'Cash out 30.75 Credits' }).click();
  await page.getByRole('button', { name: 'Reconnect and check round' }).click();
  await page
    .getByRole('heading', { name: 'Cashed out', exact: true })
    .waitFor();
  assert.deepEqual(actions, ['start', 'dig', 'cashout']);
  assert.equal(mode, 'practice');
  const mineTiles = page.getByRole('button', {
    name: /the Mysterious One/,
  });
  assert.equal(await mineTiles.count(), 5);
  assert.equal(
    await mineTiles
      .locator('img[src="/arcade/minefield/custom-2.webp"]')
      .count(),
    5,
  );
  await page.getByText('How to play and what pays').click();
  await page.getByRole('button', { name: 'Verify revealed board' }).click();
  await page.getByText('Board matches its published commitment.').waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    viewport.width,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Start hunt · 25 Credits' }).click();
  await page.getByRole('button', { name: 'Portal 1: closed' }).click();
  await page
    .getByRole('heading', { name: 'Caught by the Mysterious One', exact: true })
    .waitFor();
  const hitTile = page.getByRole('button', {
    name: 'Portal 1: the Mysterious One',
  });
  assert.equal(await hitTile.getAttribute('data-latest'), 'true');
  const mineHitArt = page.locator(
    '.mine-result img[src="/arcade/minefield/custom-2.webp"]',
  );
  await mineHitArt.waitFor();
  await mineHitArt.evaluate((image) => image.decode());
  await page.getByRole('button', { name: 'Sound FX' }).click();
  await page.getByRole('button', { name: 'Music' }).click();
  assert.equal(
    await page
      .getByRole('button', { name: 'Sound FX' })
      .getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(
    await page
      .getByRole('button', { name: 'Music' })
      .getAttribute('aria-pressed'),
    'true',
  );
  if (process.env.ARCADE_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCADE_TEST_SCREENSHOT });
  assert.deepEqual(errors, []);
  console.log(
    'Minefield browser fixture: mobile, desktop, reconnect without replay, cash out, hazard, proof and audio controls passed.',
  );
} finally {
  await browser.close();
}
