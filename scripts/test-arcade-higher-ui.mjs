import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const origin = 'https://higher-fixture.local';
const settings = {
  enabled: true,
  practice: true,
  real: true,
  entries: [10, 25],
  entryLimit: 1000,
  payoutLimit: 5000,
  predictions: 20,
  targetBps: 9500,
};
const base = {
  settings,
  balance: 100,
  revision: 0,
  blocked: null,
  round: null,
  history: [],
  archive: {
    count: 0,
    total: 4444,
    covered: 0,
    legendary: 0,
    species: [],
    rarities: [],
    cards: [],
  },
  stats: {
    rounds: 0,
    attempts: 0,
    correct: 0,
    streak: 0,
    multiplier: 0,
    entered: 0,
    paid: 0,
  },
};
const fixture = `
  import { createRoot } from 'react-dom/client';
  import { ArcadeHigher } from './src/components/arcade-higher';
  createRoot(document.getElementById('root')).render(
    <main className="higher arcade-world"><ArcadeHigher mode="practice" initial={${JSON.stringify(base)}} /></main>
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
const page = await browser.newPage({
  viewport: { width: 320, height: 800 },
  reducedMotion: 'reduce',
});
const errors = [];
page.on('pageerror', (err) => errors.push(err));
const view = structuredClone(base);
const actions = [];
const deck = 'd'.repeat(64);
const nonce = '2'.repeat(64);
const card = (tokenId, points, rarity) => ({
  tokenId,
  points,
  rarity,
  name: 'Squig #' + tokenId,
  og: true,
  legendary: rarity === 'legendary',
  species: null,
  traits: {},
});
const initial = card(1, 805, 'epic');
const revealed = card(4, 780, 'common');

await page.route(origin + '/**', async (route) => {
  const { pathname } = new URL(route.request().url());
  if (pathname === '/')
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/arcade.css"><link rel="stylesheet" href="/higher.css"><div id="root"></div><script src="/fixture.js"></script>',
    });
  if (pathname === '/fixture.js')
    return route.fulfill({
      contentType: 'application/javascript',
      body: bundled.outputFiles[0].text,
    });
  if (pathname === '/arcade.css')
    return route.fulfill({ path: 'src/app/arcade/arcade.css' });
  if (pathname === '/higher.css')
    return route.fulfill({
      path: 'src/app/arcade/higher-or-uglier/higher.css',
    });
  if (
    pathname.startsWith('/api/artwork/') ||
    pathname === '/arcade/higher/chamber.webp'
  )
    return route.fulfill({ path: 'public/arcade/higher/chamber.webp' });
  if (pathname !== '/api/arcade/higher') return route.fulfill({ status: 404 });
  if (route.request().method() === 'POST') {
    const input = route.request().postDataJSON();
    actions.push(input.action);
    if (input.action === 'start') {
      view.balance -= input.entry;
      const hash = createHash('sha256')
        .update(
          ['higher-or-uglier-v1', input.id, deck, 0, 1, 4, nonce].join('|'),
        )
        .digest('hex');
      view.round = {
        id: input.id,
        deck,
        status: 'ACTIVE',
        entry: input.entry,
        targetBps: 9500,
        limit: 20,
        correct: 0,
        gross: 0,
        award: 0,
        step: 0,
        commitment: hash,
        initial,
        current: initial,
        options: [
          {
            direction: 'higher',
            probability: 0.1,
            gross: null,
            multiplier: null,
          },
          {
            direction: 'lower',
            probability: 0.9,
            gross: 10.5,
            multiplier: 1.05,
          },
        ],
        history: [],
        createdAt: '2026-12-06T22:00:00.000Z',
      };
    } else if (input.action === 'predict') {
      assert.equal(input.direction, 'lower');
      view.round.history.push({
        from: 1,
        to: 4,
        hash: view.round.commitment,
        nonce,
        chosen: 'lower',
        correct: true,
        eligible: 9,
        total: 10,
        potentialUnits: '84',
        previous: initial,
        revealed,
      });
      view.round.correct = 1;
      view.round.step = 1;
      view.round.gross = 10.5;
      view.round.current = revealed;
      view.round.commitment = '3'.repeat(64);
    } else if (input.action === 'collect') {
      view.round.status = 'COLLECTED';
      view.round.commitment = null;
      view.round.award = view.round.gross;
      view.balance += view.round.award;
      return route.abort();
    }
  }
  return route.fulfill({ json: view });
});

try {
  await page.goto(origin);
  await page.getByRole('button', { name: 'Enter · 10 Credits' }).click();
  const higher = page.getByRole('button', {
    name: /Higher 10.00% chance Over payout limit/,
  });
  await higher.waitFor();
  assert.equal(await higher.isDisabled(), true);
  const cards = await page.locator('.higher-card').evaluateAll((elements) =>
    elements.map((element) => {
      const { left, right, width } = element.getBoundingClientRect();
      return { left, right, width };
    }),
  );
  assert.equal(cards.length, 2);
  assert.ok(Math.abs(cards[0].width - cards[1].width) < 1);
  assert.ok(cards[1].right <= 320 && cards[0].left >= 0);

  await page.getByRole('button', { name: /Lower 90.00% chance/ }).click();
  await page
    .getByText('805 → 780 UP · Lower was correct', { exact: false })
    .waitFor();
  await page.getByRole('button', { name: 'Collect 10.5 Credits' }).click();
  await page.getByRole('button', { name: 'Check saved round' }).click();
  await page.getByText('Reward collected', { exact: true }).waitFor();
  await page.getByText('Round log and card commitments').click();
  await page.getByRole('button', { name: 'Verify prediction 1' }).click();
  await page.getByText('Prediction 1 matches its commitment.').waitFor();
  assert.deepEqual(actions, ['start', 'predict', 'collect']);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
  );
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.locator('.higher-card[data-rarity]').first().waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Higher or Uglier: mobile/desktop, cap, artwork, proof and interrupted collection passed.',
  );
} finally {
  await browser.close();
}
