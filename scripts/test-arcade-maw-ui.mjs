import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { mawRound, roundCost } from '../public/arcade/maw/engine.js';

function seedMawRandom(seed) {
  crypto.getRandomValues = (values) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    values[0] = seed;
    return values;
  };
}

function fixturePortals(portalBoost) {
  let tiles = 0;
  let regular = 0;
  const picks = [5, 34, 58, 79, 94];
  return mawRound(
    (max) =>
      max === 1000
        ? tiles++ < 3
          ? 970
          : 500
        : max === 100
          ? picks[regular++ % 5]
          : 0,
    { portalBoost },
  );
}
assert.equal(fixturePortals(false).frames[0].portals, 0);
assert.equal(fixturePortals(true).frames[0].portals, 3);
assert.equal(fixturePortals(true).feature, true);
assert.equal(roundCost(25, { portalBoost: true }), 3125);
assert.equal(roundCost(25, { portalBoost: true, buyBonus: true }), 75000);

const assets = resolve('public/arcade');
const grid = [
  [0, 1, 2],
  [2, 1, 3],
  [3, 1, 4],
  [4, 0, 2],
  [2, 3, 0],
];
const finalGrid = grid.map((column, i) =>
  i < 3 ? [4, column[0], column[2]] : column,
);
let spins = 0;
const requests = [];
let persisted = {
  balance: 1000,
  bet: 25,
  free: 0,
  last: 0,
  bonusTotal: 0,
  charges: {},
  revision: 1,
  portalWaves: 0,
  roundPaid: 0,
};
let ledgerSpins = 0;
let ledgerPurchases = 0;
let rehearsalSpins = 0;
const rules = {
  extendedLadder: true,
  bets: [5, 10, 25, 50, 100, 250, 500, 1000],
  buyMultiple: 20,
  defaultBet: 25,
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (['/maw', '/maw-charm'].includes(url.pathname)) {
      const pilot =
        url.pathname === '/maw-charm'
          ? {
              balanceUnits: 1000,
              availableBackingUnits: 2_222_000,
              revision: 0,
            }
          : undefined;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        '<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="host"></div><script src="/arcade/maw/cabinet.js"></script><script>window.disposeMaw=window.UglyDexMawMountCabinet(document.getElementById("host"),' +
          JSON.stringify(pilot) +
          ');</script></body></html>',
      );
      return;
    }
    if (['/', '/persistent', '/rehearsal'].includes(url.pathname)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        '<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="host"></div><script src="/arcade/maw/client.js"></script><script>window.disposeMaw=window.UglyDexMawMount(document.getElementById("host"),' +
          (url.pathname === '/persistent' ? 'true' : 'false') +
          ',' +
          (url.pathname === '/rehearsal' ? 'true' : 'false') +
          ');</script></body></html>',
      );
      return;
    }
    if (url.pathname === '/api/arcade/practice/wallet') {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') {
        res.end(
          JSON.stringify({
            practice: true,
            nonRedeemable: true,
            enabled: true,
            state: persisted,
            rules,
            statistics: {
              spins: ledgerSpins,
              purchases: ledgerPurchases,
              spent: 25 + ledgerPurchases * 500,
              won: ledgerSpins * 7.125,
              best: [],
            },
          }),
        );
        return;
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body);
      if (input.kind === 'BUY_BONUS') {
        assert.deepEqual(input, {
          kind: 'BUY_BONUS',
          revision: persisted.revision,
          bet: 25,
          confirm: 'PRACTICE_ONLY',
        });
        assert.equal(persisted.free, 0);
        ledgerPurchases++;
        persisted = {
          ...persisted,
          balance: persisted.balance - 500,
          free: 3,
          revision: persisted.revision + 1,
          last: 0,
          bonusTotal: 0,
        };
        res.end(
          JSON.stringify({
            practice: true,
            nonRedeemable: true,
            bonusPurchased: true,
            state: persisted,
            rules,
          }),
        );
        return;
      }
      assert.deepEqual(input, {
        kind: 'SPIN',
        revision: persisted.revision,
        bet: 25,
      });
      ledgerSpins++;
      const free = persisted.free > 0;
      persisted = {
        ...persisted,
        balance: persisted.balance - (free ? 0 : 25) + 7.125,
        free: free ? persisted.free - 1 : 0,
        archive: free ? [0, 1, 2] : persisted.archive,
        bonusTotal: free ? persisted.bonusTotal + 7.125 : 0,
        revision: persisted.revision + 1,
        last: 7.125,
      };
      res.end(
        JSON.stringify({
          practice: true,
          nonRedeemable: true,
          bet: 25,
          free,
          priorCharge: 0,
          rules,
          state: persisted,
          result: {
            initialGrid: grid,
            grid,
            finalGrid: grid,
            charged: false,
            overload: 0,
            factor: 1,
            mawReel: free ? 2 : null,
            freeAward: 0,
            maxWinHit: false,
            totalWin: 7.125,
            wins: [],
            waves: [],
          },
        }),
      );
      return;
    }
    if (url.pathname === '/api/arcade/maw/practice/spin') {
      assert.equal(req.method, 'POST');
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = JSON.parse(body);
      if (input.portalOnly) {
        rehearsalSpins++;
        assert(input.state.free > 0);
        const free = input.state.free - 1;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            practice: true,
            bet: 25,
            free: true,
            priorCharge: 0,
            rules: { ...rules, buyMultiple: null },
            state: {
              balance: 0,
              bet: 25,
              free,
              last: 0,
              bonusTotal: 0,
              charges: {},
              revision: input.state.revision + 1,
              portalWaves: 0,
              roundPaid: 0,
            },
            result: {
              initialGrid: grid,
              grid,
              finalGrid: grid,
              charged: false,
              overload: 0,
              factor: 1,
              mawReel: 2,
              freeAward: 0,
              maxWinHit: false,
              totalWin: 0,
              wins: [],
              waves: [],
            },
          }),
        );
        return;
      }
      requests.push(input);
      assert.equal(input.bet, 25);
      assert.equal(input.portalOnly, false);
      assert.equal(input.buyFrenzy, undefined);
      spins++;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          practice: true,
          bet: 25,
          free: false,
          priorCharge: 0,
          rules: {
            extendedLadder: true,
            bets: [5, 10, 25, 50, 100, 250, 500, 1000],
            buyMultiple: null,
          },
          result: {
            initialGrid: grid,
            grid,
            finalGrid,
            charged: false,
            overload: 0,
            factor: 1,
            freeAward: 0,
            maxWinHit: false,
            totalWin: 7.5,
            wins: [{ symbol: 1 }],
            waves: [
              {
                wins: [
                  {
                    cells: [
                      [0, 1],
                      [1, 1],
                      [2, 1],
                    ],
                  },
                ],
                amount: 7.5,
                multiplier: 1,
                origins: grid.map((_, i) => (i < 3 ? [null, 0, 2] : [0, 1, 2])),
                next: finalGrid,
              },
            ],
          },
          state: {
            balance: 0,
            bet: 25,
            free: 0,
            last: 7.5,
            bonusTotal: 0,
            charges: {},
            revision: spins,
            portalWaves: 0,
            roundPaid: 0,
          },
        }),
      );
      return;
    }
    if (!url.pathname.startsWith('/arcade/')) {
      res.writeHead(404).end();
      return;
    }
    const filename = resolve(assets, url.pathname.slice('/arcade/'.length));
    assert(filename.startsWith(assets + '/'));
    res.setHeader(
      'Content-Type',
      filename.endsWith('.js')
        ? 'application/javascript'
        : filename.endsWith('.css')
          ? 'text/css'
          : 'image/webp',
    );
    res.end(await readFile(filename));
  } catch {
    res.writeHead(500).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
let browser;
const captureDir = process.env.MAW_SCREENSHOTS_DIR;
async function capture(page, name) {
  if (!captureDir) return;
  await mkdir(captureDir, { recursive: true });
  await page.locator('.reactor').screenshot({
    path: resolve(captureDir, 'maw-' + name + '.png'),
  });
}
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.MAW_TEST_CHROMIUM || undefined,
  });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.locator('#spin').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#reels .tile').count(), 15);
  assert.equal(await page.locator('#rungs span').count(), 12);
  assert(await page.locator('#frenzyEntry').isDisabled());
  await page.locator('#paytable').click();
  assert(await page.locator('#modal').isVisible());
  assert.match(await page.locator('#contents').innerText(), /Cascade ladder/);
  await page.locator('#close').click();
  await page.locator('#city').click();
  assert(await page.locator('.scene.lit').count());
  await page.locator('#spin').click();
  await page.waitForFunction(() =>
    document
      .getElementById('host')
      .shadowRoot.getElementById('status')
      .textContent.includes('Won 7.5'),
  );
  assert.equal(await page.locator('#lastWin').innerText(), '7.5');
  assert.equal(spins, 1);
  assert.equal(requests.length, 1);
  await page.evaluate(() => window.disposeMaw());
  assert.equal(await page.locator('#reels').count(), 0);
  await page.evaluate(() => {
    window.disposeMaw = window.UglyDexMawMount(document.getElementById('host'));
  });
  assert.equal(await page.locator('#reels .tile').count(), 15);
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert(await page.locator('#spin').isVisible());
  await page.evaluate(() => window.disposeMaw());
  await page.goto('http://127.0.0.1:' + server.address().port + '/persistent');
  await page.waitForFunction(
    () =>
      document.getElementById('host').shadowRoot.getElementById('balance')
        .textContent === '1,000',
  );
  await page.locator('#spin').click();
  await page.waitForFunction(
    () =>
      document.getElementById('host').shadowRoot.getElementById('balance')
        .textContent === '982.125',
  );
  assert.equal(ledgerSpins, 1);
  await page.reload();
  await page.waitForFunction(
    () =>
      document.getElementById('host').shadowRoot.getElementById('balance')
        .textContent === '982.125',
  );
  assert.equal(
    ledgerSpins,
    1,
    'Reload restores persisted balance without another spin',
  );
  await page.locator('#frenzyEntry').click();
  await page.locator('#confirmFrenzy').click();
  await page.waitForFunction(() =>
    document
      .getElementById('host')
      .shadowRoot.getElementById('status')
      .textContent.includes('Frenzy complete'),
  );
  assert.equal(ledgerPurchases, 1);
  assert.equal(ledgerSpins, 4);
  assert.equal(persisted.balance, 503.5);
  assert.equal(await page.locator('#found').innerText(), '3 / 5');
  await page.reload();
  await page.waitForFunction(
    () =>
      document.getElementById('host').shadowRoot.getElementById('found')
        .textContent === '3 / 5',
  );
  await page.goto('http://127.0.0.1:' + server.address().port + '/rehearsal');
  await page.locator('#spin').click();
  await page.waitForFunction(() =>
    document
      .getElementById('host')
      .shadowRoot.getElementById('status')
      .textContent.includes('Frenzy complete'),
  );
  assert.equal(rehearsalSpins, 3);
  assert.equal(ledgerPurchases, 1);
  assert.equal(ledgerSpins, 4);
  assert.equal(persisted.balance, 503.5);
  await page.evaluate(() => window.disposeMaw());
  assert.deepEqual(errors, []);
  console.log(
    'Maw presentation fixture: PASS (mobile, desktop, free spin, persistent wallet, reload, paytable, cleanup)',
  );

  const maw = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  });
  const gameErrors = [];
  const gameApiRequests = [];
  maw.on('pageerror', (error) => gameErrors.push(error.message));
  maw.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      gameApiRequests.push(request.url());
  });
  // A paying board, cascades, a Maw Wild nudge with a Portal reset, and Frenzy.
  await maw.addInitScript(seedMawRandom, 30747);
  await maw.goto('http://127.0.0.1:' + server.address().port + '/maw');
  const status = maw.getByRole('status');
  await status.filter({ hasText: 'Ready to spin' }).waitFor();
  assert.equal(
    await maw.locator('.scenecontent .eyebrow').innerText(),
    'PRACTICE',
  );
  assert.match(
    await maw
      .locator('.reactor-lab')
      .evaluate((element) => getComputedStyle(element).backgroundImage),
    /\/arcade\/maw\/reactor\/lab\.webp/,
  );
  assert.equal(await maw.locator('#board .tile').count(), 20);
  for (const width of [320, 390, 1280]) {
    await maw.setViewportSize({ width, height: 844 });
    assert(
      await maw
        .locator('.maw-root')
        .evaluate((cabinet) => cabinet.scrollWidth <= cabinet.clientWidth + 1),
    );
  }
  assert.equal(await maw.locator('.maw-window').isVisible(), false);
  await capture(maw, 'desktop');
  await maw.setViewportSize({ width: 390, height: 844 });
  const mawWindow = maw.locator('.maw-window');
  assert(await mawWindow.isVisible());
  assert.equal(
    await mawWindow.evaluate(
      (element) => getComputedStyle(element, '::after').opacity,
    ),
    '0',
  );
  await capture(maw, 'mobile');
  const idleReelFrame = await maw.locator('.playfield').boundingBox();
  if (captureDir) await maw.setViewportSize({ width: 1280, height: 900 });
  await maw.getByLabel('Bet size').selectOption('10');
  await maw.evaluate(() => {
    const root = document.getElementById('host').shadowRoot;
    const trace = (window.mawTrace = { reveals: [] });
    const observer = new MutationObserver(() => {
      const rolling = root.querySelectorAll('.reel.rolling').length;
      if (rolling === 5) trace.rolled = true;
      if (rolling === 4)
        trace.staggered = !root
          .querySelector('.reel')
          .classList.contains('rolling');
      const group = root.querySelectorAll('.tile.group-win');
      if (group.length && !trace.firstGroup) trace.firstGroup = group.length;
      const clearing = root.querySelectorAll('.tile.clearing');
      if (clearing.length && !trace.firstClear) {
        trace.firstClear = clearing.length;
        trace.goldCleared = root.querySelectorAll(
          '.nudge-wild.clearing',
        ).length;
      }
      if (root.querySelector('.tile.falling')) trace.fell = true;
      if (
        root.getElementById('ladder').querySelector('.current')?.textContent ===
        '1.5×'
      )
        trace.ladder = true;
      if (root.querySelector('.tile.nudging')) trace.nudged = true;
      const effect = root.getElementById('effect');
      const title = root.getElementById('effectText').textContent;
      if (!effect.hidden && !trace.reveals.includes(title))
        trace.reveals.push(title);
      const mutated = root.querySelector('.reel.mutated');
      if (mutated && !trace.feast)
        trace.feast = mutated.querySelectorAll(
          'img[alt="Mutation Wild"]',
        ).length;
      if (root.getElementById('bonusMultiplier').textContent === '2×')
        trace.bonusGrew = true;
      if (
        !root.getElementById('board').hasAttribute('aria-busy') &&
        trace.rolled
      )
        observer.disconnect();
    });
    observer.observe(root, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });
  await maw.locator('#spin').click();
  assert.equal(await maw.locator('#balance').innerText(), '990');
  if (captureDir) {
    await maw.locator('.tile.group-win').first().waitFor();
    await capture(maw, 'active');
    await maw.setViewportSize({ width: 390, height: 844 });
  }
  await maw.locator('.frenzy-active').waitFor({ timeout: 60000 });
  const frenzyStart = maw.getByRole('dialog', {
    name: 'Feeding Frenzy',
    exact: true,
  });
  await frenzyStart.waitFor();
  assert.match(
    await frenzyStart.innerText(),
    /3 Portals opened · 5 free spins/,
  );
  assert.equal(await maw.locator('#freeLeft').innerText(), '5');
  assert.equal(await maw.locator('#modeTitle').innerText(), 'FRENZY');
  assert.equal(await maw.locator('#spin').isDisabled(), true);
  await maw.keyboard.press('Escape');
  assert.equal(await frenzyStart.isVisible(), true);
  await frenzyStart.getByRole('button', { name: 'Start Frenzy' }).click();
  await maw.locator('#freeLeft').filter({ hasText: '4' }).waitFor();
  assert.equal(
    await mawWindow.evaluate(
      (element) => getComputedStyle(element, '::after').opacity,
    ),
    '1',
  );
  const frenzyReelFrame = await maw.locator('.playfield').boundingBox();
  assert.equal(frenzyReelFrame.height, idleReelFrame.height);
  const crownRect = await mawWindow.boundingBox();
  const reelRect = await maw.locator('#board').boundingBox();
  assert(crownRect.y + crownRect.height <= reelRect.y + 1);
  const controlsReachable = await maw.evaluate(() => {
    const root = document.getElementById('host').shadowRoot;
    root.querySelector('.marquee').scrollIntoView({ block: 'start' });
    return ['#board', '#spin', '#skip', '.maw-window'].every((selector) => {
      const rect = root.querySelector(selector).getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
  });
  assert(controlsReachable);
  if (captureDir) {
    await mkdir(captureDir, { recursive: true });
    await maw.screenshot({
      path: resolve(captureDir, 'maw-mobile-feeding-frenzy.png'),
    });
    await maw.setViewportSize({ width: 1280, height: 900 });
    await capture(maw, 'feeding-frenzy');
    await maw.setViewportSize({ width: 390, height: 844 });
  }
  await status
    .filter({ hasText: 'Feeding Frenzy complete · Bet 10 · Won 19.8' })
    .waitFor({ timeout: 60_000 });
  const frenzyResult = maw.getByRole('dialog', {
    name: 'Feeding Frenzy complete',
  });
  await frenzyResult.waitFor();
  assert.equal(
    await frenzyResult.locator('#frenzyAward').innerText(),
    '3.6 credits',
  );
  assert.equal(await frenzyResult.locator('#frenzyRound').innerText(), '19.8');
  assert.equal(await frenzyResult.locator('#frenzyCost').innerText(), '10');
  assert.equal(await frenzyResult.locator('#frenzyNet').innerText(), '+9.8');
  assert.equal(await maw.locator('#spin').isDisabled(), true);
  await maw.keyboard.press('Escape');
  assert.equal(await frenzyResult.isVisible(), true);
  await frenzyResult.getByRole('button', { name: 'Continue' }).click();
  assert.equal(await maw.locator('#modeTitle').innerText(), 'MAW');
  assert.equal(await maw.locator('#total').innerText(), '19.8');
  assert.equal(await maw.locator('#balance').innerText(), '1,009.8');
  assert.equal(await maw.locator('#freeLeft').innerText(), '0');
  assert.equal(await maw.locator('#bonusMultiplier').innerText(), '3×');
  assert.deepEqual(await maw.evaluate(() => window.mawTrace), {
    reveals: [
      'FRENZY UNLOCKED',
      'MAW NUDGE',
      'PORTAL RESET',
      'REEL DEVOURED',
      '2× BONUS',
      '3× BONUS',
    ],
    rolled: true,
    staggered: true,
    firstGroup: 7,
    firstClear: 7,
    goldCleared: 0,
    fell: true,
    ladder: true,
    nudged: true,
    feast: 4,
    bonusGrew: true,
  });
  await maw.getByRole('button', { name: 'Next winning group' }).click();
  assert.match(await maw.locator('#winDetail').innerText(), /7 × Space Cowboy/);
  assert.equal(
    await maw.locator('#stageDetail').innerText(),
    'Review · Base spin',
  );
  assert.equal(await maw.locator('#last').innerText(), '0.5');
  await maw.emulateMedia({ reducedMotion: 'reduce' });
  await maw.locator('#spin').click();
  await maw.evaluate(() => window.disposeMaw());
  await maw.waitForFunction(
    () => document.getElementById('host').shadowRoot.childElementCount === 0,
  );
  assert.deepEqual(gameApiRequests, []);
  const charm = await browser.newPage({ reducedMotion: 'reduce' });
  const charmRequests = [];
  await charm.route('**/api/arcade/maw/charm', async (route) => {
    const request = route.request().postDataJSON();
    charmRequests.push(request);
    if (charmRequests.length === 1) {
      await route.fulfill({ status: 503 });
      return;
    }
    const round = mawRound((max) => (max === 1000 ? 500 : 99));
    const awardUnits = Math.round(round.total * 100) * request.bet;
    await route.fulfill({
      json: {
        round,
        stakeUnits: 500,
        awardUnits,
        balanceUnits: 500 + awardUnits,
        availableBackingUnits: 2_222_500 - awardUnits,
        revision: 1,
      },
    });
  });
  await charm.goto('http://127.0.0.1:' + server.address().port + '/maw-charm');
  const charmStatus = charm.getByRole('status');
  await charmStatus.filter({ hasText: 'Ready to spin' }).waitFor();
  assert.equal(
    await charm.locator('.scenecontent .eyebrow').innerText(),
    'REAL CREDITS',
  );
  assert.equal(await charm.locator('#balance').innerText(), '10');
  assert.equal(await charm.getByLabel('Bet size').inputValue(), '5');
  assert.match(
    await charm.locator('#spinCost').innerText(),
    /5 CHARM credits.*Max win 22,220/,
  );
  await charm.getByLabel('Bet size').selectOption('10');
  assert.equal(await charm.locator('#spin').isDisabled(), true);
  await charm.getByLabel('Bet size').selectOption('5');
  assert.equal(await charm.locator('#buyBonus').isDisabled(), true);
  await charm.locator('#spin').click();
  await charmStatus.filter({ hasText: 'Round complete' }).waitFor();
  assert.deepEqual(
    charmRequests[0],
    charmRequests[1],
    'Retry reuses the exact request',
  );
  assert.deepEqual(Object.keys(charmRequests[0]).sort(), [
    'bet',
    'buyBonus',
    'portalBoost',
    'requestId',
    'revision',
  ]);
  assert.equal(charmRequests.length, 2);
  await charm.close();
  assert.deepEqual(gameErrors, []);
  console.log(
    'Unified Maw fixture: PASS (classic reels, gravity and ladder, Maw Wild nudges, Portal reset, Feeding Frenzy, five free spins, one bet, win review and cleanup)',
  );

  const controls = await browser.newPage({
    viewport: { width: 320, height: 844 },
    reducedMotion: 'reduce',
  });
  controls.on('pageerror', (error) => gameErrors.push(error.message));
  controls.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      gameApiRequests.push(request.url());
  });
  await controls.addInitScript(seedMawRandom, 35);
  const cabinetUrl = 'http://127.0.0.1:' + server.address().port + '/maw';

  const suspense = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  suspense.on('pageerror', (error) => gameErrors.push(error.message));
  await suspense.addInitScript(() => {
    const picks = [5, 34, 58, 79, 94];
    const draws = Array.from({ length: 20 }, (_, tile) =>
      tile === 0 || tile === 5 || (location.search === '?hit' && tile === 16)
        ? [990]
        : [500, picks[tile % 5]],
    ).flat();
    let step = 0;
    crypto.getRandomValues = (values) => {
      values[0] = draws[step++] ?? (step % 2 === draws.length % 2 ? 94 : 500);
      return values;
    };
  });
  for (const outcome of ['miss', 'hit', 'skip', 'reduced']) {
    await suspense.emulateMedia({
      reducedMotion: outcome === 'reduced' ? 'reduce' : 'no-preference',
    });
    await suspense.goto(cabinetUrl + '?' + outcome);
    await suspense
      .getByRole('status')
      .filter({ hasText: 'Ready to spin' })
      .waitFor();
    const board = suspense.locator('#board');
    const marquee = suspense.locator('#marquee');
    const pending = suspense.locator('.reel.portal-pending');
    // The miss message lasts just 280 ms, shorter than a locator polling interval.
    const landing =
      outcome === 'hit' || outcome === 'miss'
        ? marquee.evaluate(
            (node, expected) =>
              new Promise((resolve) => {
                const observer = new MutationObserver(() => {
                  if (node.textContent === expected) {
                    observer.disconnect();
                    resolve(true);
                  }
                });
                observer.observe(node, { childList: true });
                setTimeout(() => {
                  observer.disconnect();
                  resolve(false);
                }, 10000);
              }),
            outcome === 'hit' ? 'THIRD PORTAL LANDED' : 'TWO PORTALS LANDED',
          )
        : null;
    await suspense.locator('#spin').click();
    if (outcome === 'reduced') {
      const finish = await Promise.race([
        pending.waitFor().then(() => 'anticipation'),
        suspense
          .getByRole('status')
          .filter({ hasText: 'Round complete' })
          .waitFor()
          .then(() => 'complete'),
      ]);
      assert.equal(finish, 'complete');
    } else {
      await pending.waitFor();
      assert.equal(await suspense.locator('.reel.rolling').count(), 3);
      assert.equal(await suspense.locator('#portals').innerText(), '2 / 3');
      assert.equal(await marquee.innerText(), 'ONE PORTAL TO GO');
      assert.equal(
        await pending
          .locator('.rolling-strip')
          .evaluate((strip) => strip.getAnimations()[0].playbackRate),
        0.55,
      );
      if (outcome === 'skip') {
        await suspense.getByRole('button', { name: 'Skip animation' }).click();
      } else {
        assert.equal(await landing, true, 'Marquee shows the portal outcome');
      }
    }
    if (outcome === 'hit') {
      const start = suspense.getByRole('button', { name: 'Start Frenzy' });
      await start.waitFor();
      assert.equal(await suspense.locator('#freeLeft').innerText(), '5');
    } else {
      await board.waitFor();
      await suspense.locator('#board[aria-busy]').waitFor({ state: 'hidden' });
    }
    assert.equal(
      await suspense
        .locator('.portal-pending, .portal-anticipation, .portal-landed')
        .count(),
      0,
    );
  }
  await suspense.close();

  await controls.goto(cabinetUrl);
  await controls
    .getByRole('status')
    .filter({ hasText: 'Ready to spin' })
    .waitFor();
  assert(
    await controls
      .locator('.maw-root')
      .evaluate((cabinet) => cabinet.scrollWidth <= cabinet.clientWidth + 1),
  );
  await controls.getByRole('button', { name: 'Decrease bet' }).click();
  assert.equal(await controls.getByLabel('Bet size').inputValue(), '10');
  await controls.getByRole('button', { name: 'Increase bet' }).click();
  assert.equal(await controls.getByLabel('Bet size').inputValue(), '25');
  await controls.getByRole('button', { name: 'Decrease bet' }).click();
  await controls.getByRole('checkbox', { name: /Portal Boost/ }).check();
  assert.equal(await controls.locator('#spinCost').innerText(), '12.5 credits');
  assert.match(await controls.locator('#buyPrice').innerText(), /^300 credits/);
  await controls.locator('#buyBonus').click();
  await controls.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await controls.locator('#balance').innerText(), '1,000');
  await controls.locator('#buyBonus').click();
  await controls.getByRole('button', { name: 'Buy for 300 credits' }).click();
  assert.equal(await controls.locator('#balance').innerText(), '700');
  const boughtStart = controls.getByRole('dialog', {
    name: 'Feeding Frenzy',
    exact: true,
  });
  await boughtStart.waitFor();
  assert.match(await boughtStart.innerText(), /Bonus buy · 5 free spins/);
  await boughtStart.getByRole('button', { name: 'Start Frenzy' }).click();
  await controls.getByRole('button', { name: 'Skip animation' }).click();
  await controls
    .getByRole('status')
    .filter({ hasText: 'Feeding Frenzy complete · Bonus cost 300 · Won 308.5' })
    .waitFor();
  const boughtResult = controls.getByRole('dialog', {
    name: 'Feeding Frenzy complete',
  });
  await boughtResult.waitFor();
  assert.equal(
    await boughtResult.locator('#frenzyAward').innerText(),
    '308.5 credits',
  );
  await boughtResult.getByRole('button', { name: 'Continue' }).click();
  assert.equal(await controls.locator('#balance').innerText(), '1,008.5');
  await controls.locator('#board[aria-busy]').waitFor({ state: 'hidden' });
  await controls.locator('#spin').click();
  await controls.getByRole('button', { name: 'Skip animation' }).click();
  await controls.locator('#board[aria-busy]').waitFor({ state: 'hidden' });
  assert.equal(await controls.locator('#board .tile').count(), 20);
  assert.equal(await controls.locator('#skip').isVisible(), false);
  assert.equal(await controls.locator('.frenzy-active').count(), 0);

  await controls.locator('.reactor-audio summary').click();
  await controls.getByLabel('Effects volume').fill('33');
  assert.equal(await controls.getByLabel('Effects volume').inputValue(), '33');
  await controls.getByRole('button', { name: 'Maw sound effects' }).click();
  assert.equal(
    await controls.locator('#sound').getAttribute('aria-pressed'),
    'true',
  );
  await controls.getByRole('button', { name: 'Maw sound effects' }).click();
  assert.equal(
    await controls.locator('#sound').getAttribute('aria-pressed'),
    'false',
  );
  await controls.locator('.reactor-audio summary').click();
  if (await controls.locator('#fullscreen').isVisible()) {
    await controls.locator('#fullscreen').click();
    await controls.getByRole('button', { name: 'Exit fullscreen' }).waitFor();
    await controls.locator('#fullscreen').click();
    await controls
      .getByRole('button', { name: 'Fullscreen', exact: true })
      .waitFor();
  }

  const automatic = await browser.newPage({ reducedMotion: 'reduce' });
  automatic.on('pageerror', (error) => gameErrors.push(error.message));
  await automatic.addInitScript(() => {
    const draws = [500, 10, 500, 40, 500, 55, 500, 75, 500, 95];
    let step = 0;
    crypto.getRandomValues = (values) => {
      values[0] = draws[step++ % draws.length];
      return values;
    };
  });
  await automatic.goto(cabinetUrl);
  await automatic.getByLabel('Bet size').selectOption('5');
  await automatic.getByRole('checkbox', { name: /Portal Boost/ }).check();
  assert.deepEqual(
    await automatic
      .getByLabel('Auto-spins')
      .locator('option')
      .allTextContents(),
    ['10', '20', '50', '100'],
  );
  const automaticBalance = automatic.locator('#balance');
  const startAuto = automatic.getByRole('button', {
    name: 'Start',
    exact: true,
  });
  const stopAuto = automatic.getByRole('button', { name: /Stop ·/ });
  await startAuto.click();
  await stopAuto.waitFor();
  assert(await automatic.getByLabel('Bet size').isDisabled());
  await startAuto.waitFor();
  assert.equal(
    await automaticBalance.innerText(),
    '937.5',
    'Ten boosted rounds cost exactly 62.5',
  );
  await automatic.getByLabel('Auto-spins').selectOption('20');
  await startAuto.click();
  await stopAuto.click();
  await startAuto.waitFor();
  assert.equal(
    await automaticBalance.innerText(),
    '931.25',
    'Stop settles the current spin and prevents the next charge',
  );
  await automatic.getByLabel('Bet size').selectOption('250');
  await automatic.getByLabel('Auto-spins').selectOption('100');
  await startAuto.click();
  await startAuto.waitFor();
  assert.equal(
    await automaticBalance.innerText(),
    '306.25',
    'Auto stops before an unaffordable stake',
  );
  assert(await startAuto.isDisabled());
  await automatic.reload();
  await automatic.getByLabel('Bet size').selectOption('5');
  await automatic.getByLabel('Auto-spins').selectOption('50');
  await startAuto.click();
  await automatic.evaluate(() => {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await startAuto.waitFor();
  await automatic.locator('#board[aria-busy]').waitFor({ state: 'detached' });
  assert.equal(
    await automaticBalance.innerText(),
    '995',
    'A hidden tab settles the current round and stops auto-spin',
  );
  assert(await startAuto.isDisabled());
  const frenzyAuto = await browser.newPage({ reducedMotion: 'reduce' });
  frenzyAuto.on('pageerror', (error) => gameErrors.push(error.message));
  await frenzyAuto.addInitScript(seedMawRandom, 29182);
  await frenzyAuto.goto(cabinetUrl);
  await frenzyAuto.getByLabel('Bet size').selectOption('10');
  await frenzyAuto.evaluate(() => {
    const effect = document
      .getElementById('host')
      .shadowRoot.getElementById('effect');
    window.sawFrenzyRetrigger = false;
    const observer = new MutationObserver(() => {
      if (
        !effect.hidden &&
        effect.querySelector('strong').textContent === '+4 FREE SPINS'
      ) {
        window.sawFrenzyRetrigger = true;
        observer.disconnect();
      }
    });
    observer.observe(effect, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });
  await frenzyAuto.locator('#autoSpin').click();
  await frenzyAuto.getByRole('button', { name: 'Skip animation' }).click();
  const autoFrenzyStart = frenzyAuto.getByRole('button', {
    name: 'Start Frenzy',
  });
  await autoFrenzyStart.waitFor();
  assert.match(
    await frenzyAuto
      .getByRole('dialog', { name: 'Feeding Frenzy', exact: true })
      .innerText(),
    /4 Portals opened · 6 free spins/,
  );
  assert.equal(await frenzyAuto.locator('#autoSpin').innerText(), 'Start');
  await autoFrenzyStart.click();
  const autoFrenzyResult = frenzyAuto.getByRole('dialog', {
    name: 'Feeding Frenzy complete',
  });
  await autoFrenzyResult.waitFor();
  assert.match(await autoFrenzyResult.innerText(), /10 free spins played/);
  assert.equal(
    await frenzyAuto.evaluate(() => window.sawFrenzyRetrigger),
    true,
  );
  await autoFrenzyResult.getByRole('button', { name: 'Continue' }).click();
  await frenzyAuto.locator('#spin:not([disabled])').waitFor();
  assert.equal(await frenzyAuto.locator('#autoSpin').innerText(), 'Start');
  assert.equal(await frenzyAuto.locator('#balance').innerText(), '1,415.6');
  assert.deepEqual(gameErrors, []);
  assert.deepEqual(gameApiRequests, []);
  console.log(
    'Maw controls fixture: PASS (stake steps, boosted odds and pricing, bonus buy and cancel, big-win tier, auto count, stop and balance limits)',
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
