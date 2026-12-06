import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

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
    if (['/nudge', '/cascade'].includes(url.pathname)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        '<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="host"></div><script src="/arcade/maw/nudge-preview.js"></script><script>window.disposeMaw=window.UglyDexMawNudgeMount(document.getElementById("host"),' +
          JSON.stringify(url.pathname.slice(1)) +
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
try {
  browser = await chromium.launch({ headless: true });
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

  const nudge = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  });
  const nudgeErrors = [];
  const nudgeApiRequests = [];
  nudge.on('pageerror', (error) => nudgeErrors.push(error.message));
  nudge.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      nudgeApiRequests.push(request.url());
  });
  await nudge.addInitScript(() => {
    let draws = 0;
    crypto.getRandomValues = (values) => {
      // Start with two Maw Wilds. Add a Portal Arrow in the first respin.
      values[0] = [8, 16, 68].includes(draws++) ? 0 : 75;
      return values;
    };
  });
  await nudge.goto('http://127.0.0.1:' + server.address().port + '/nudge');
  await nudge.locator('.nudge .sceneart').waitFor({ state: 'attached' });
  assert.match(
    await nudge
      .locator('.sceneart')
      .evaluate((element) => getComputedStyle(element).backgroundImage),
    /\/arcade\/city\.webp/,
  );
  assert.equal(await nudge.locator('#board .tile').count(), 20);
  const portrait = nudge.locator('#board .tile img').first();
  assert.match(await portrait.getAttribute('src'), /\/arcade\/210\.webp/);
  assert(
    await portrait.evaluate(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  for (const width of [320, 390, 1280]) {
    await nudge.setViewportSize({ width, height: 844 });
    assert(
      await nudge
        .locator('.nudge')
        .evaluate((cabinet) => cabinet.scrollWidth <= cabinet.clientWidth + 1),
    );
  }
  await nudge.setViewportSize({ width: 390, height: 844 });
  await nudge.getByLabel('Bet size').selectOption('50');
  await nudge.getByRole('checkbox', { name: 'Maw Overdrive' }).check();
  await nudge.locator('#spin').click();
  assert.equal(await nudge.locator('#stake').innerText(), '50');
  assert.equal(await nudge.locator('#balance').innerText(), '950');
  assert(await nudge.getByLabel('Bet size').isDisabled());
  assert.equal(await nudge.locator('.reel.rolling').count(), 5);
  assert(await nudge.locator('#spin').isDisabled());
  await nudge.waitForFunction(() => {
    const root = document.getElementById('host').shadowRoot;
    const reels = [...root.querySelectorAll('.reel')];
    return (
      !reels[0].classList.contains('rolling') &&
      reels.at(-1).classList.contains('rolling')
    );
  });
  await nudge.locator('#payline').waitFor({ state: 'visible' });
  assert.match(
    await nudge.locator('#lineDetail').innerText(),
    /Base spin · Line \d+ · \d matched/,
  );
  assert(
    await nudge.locator('#payline').evaluate((canvas) =>
      canvas
        .getContext('2d')
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value, index) => index % 4 === 3 && value > 0),
    ),
  );
  await nudge.locator('.tile.clearing').first().waitFor({ state: 'visible' });
  assert.equal(await nudge.locator('.tile.held-wild').count(), 2);
  await nudge.locator('.tile.landing').first().waitFor({ state: 'visible' });
  await nudge
    .getByText('PORTAL RESET', { exact: true })
    .waitFor({ state: 'visible' });
  await nudge
    .getByRole('status')
    .filter({ hasText: 'Maw Nudge complete' })
    .waitFor();
  assert(Number(await nudge.locator('#count').innerText()) >= 2);
  assert(await nudge.locator('#spin').isEnabled());
  const meter = async (id) =>
    Number((await nudge.locator('#' + id).innerText()).replaceAll(',', ''));
  assert((await meter('total')) > 0);
  assert.equal(
    await meter('balance'),
    Math.round((950 + (await meter('total'))) * 100) / 100,
  );
  await nudge.getByRole('button', { name: 'Next winning line' }).click();
  await nudge.locator('#payline').waitFor({ state: 'visible' });
  assert.match(
    await nudge.locator('#lineDetail').innerText(),
    /Line \d+ · \d matched/,
  );
  assert.deepEqual(nudgeApiRequests, []);
  assert.deepEqual(nudgeErrors, []);
  await nudge.emulateMedia({ reducedMotion: 'reduce' });
  await nudge.getByLabel('Bet size').selectOption('10');
  await nudge.locator('#spin').click();
  await nudge
    .getByRole('status')
    .filter({ hasText: 'Spin complete' })
    .waitFor();
  assert.equal(await meter('stake'), 10);
  assert.equal(await meter('total'), 252);
  await nudge.locator('#spin').click();
  await nudge.evaluate(() => window.disposeMaw());
  await nudge.waitForFunction(
    () => document.getElementById('host').shadowRoot.childElementCount === 0,
  );
  assert.deepEqual(nudgeErrors, []);
  console.log(
    'Maw Nudge fixture: PASS (practice bets and settlement, paylines, classic reel stops, clear and refill, Portal reset, reduced motion, teardown)',
  );

  const cascade = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'no-preference',
  });
  const cascadeErrors = [];
  const cascadeApiRequests = [];
  cascade.on('pageerror', (error) => cascadeErrors.push(error.message));
  cascade.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      cascadeApiRequests.push(request.url());
  });
  await cascade.addInitScript(() => {
    // Seven paying Squigs are scattered across the base board with three
    // sticky Portals. The replacement draws contain no groups of seven.
    const base = [
      0, 99, 0, 30, 0, 55, 0, 99, 75, 0, 55, 90, 30, 0, 90, 99, 55, 0, 30, 90,
    ];
    const free = [
      0, 30, 0, 30, 0, 55, 0, 55, 75, 0, 55, 90, 30, 0, 90, 75, 55, 0, 30, 90,
    ];
    const draws = [
      ...base,
      30,
      55,
      75,
      90,
      30,
      55,
      90,
      ...Array.from({ length: 5 }, () => [
        ...free,
        55,
        75,
        75,
        90,
        90,
        30,
        30,
      ]).flat(),
    ];
    let step = 0;
    crypto.getRandomValues = (values) => {
      values[0] = draws[step++] ?? 75;
      return values;
    };
  });
  await cascade.goto('http://127.0.0.1:' + server.address().port + '/cascade');
  await cascade
    .getByRole('status')
    .filter({ hasText: 'Ready to spin' })
    .waitFor();
  await cascade.getByLabel('Bet size').selectOption('10');
  // Read short-lived animation states in the page so a busy runner cannot
  // miss them between Playwright calls.
  await cascade.evaluate(() => {
    const root = document.getElementById('host').shadowRoot;
    const trace = (window.cascadeTrace = {});
    const observer = new MutationObserver(() => {
      const group = root.querySelectorAll('.tile.group-win');
      if (group.length && !trace.firstGroup) {
        trace.firstGroup = group.length;
        trace.firstHit = root.getElementById('last').textContent;
      }
      const clearing = root.querySelectorAll('.tile.clearing');
      if (clearing.length && !trace.firstClear) {
        trace.firstClear = clearing.length;
        trace.portalsCleared = root.querySelectorAll(
          '.portal-scatter.clearing',
        ).length;
      }
      if (root.querySelector('.tile.falling')) trace.fell = true;
      if (root.querySelector('.tile.landing')) trace.landed = true;
      const effect = root.getElementById('effect');
      if (
        !effect.hidden &&
        root.getElementById('effectText').textContent === 'PORTAL FREE SPINS'
      ) {
        trace.portalSpins = root.getElementById('freeLeft').textContent;
        observer.disconnect();
      }
    });
    observer.observe(root, {
      attributes: true,
      childList: true,
      subtree: true,
    });
  });
  await cascade.locator('#spin').click();
  assert.equal(await cascade.locator('#balance').innerText(), '990');
  await cascade
    .getByRole('status')
    .filter({ hasText: 'Portal free spins complete' })
    .waitFor();
  assert.deepEqual(await cascade.evaluate(() => window.cascadeTrace), {
    firstGroup: 7,
    firstHit: '2',
    firstClear: 7,
    portalsCleared: 0,
    fell: true,
    landed: true,
    portalSpins: '5',
  });
  assert(await cascade.locator('#payline').isHidden());
  assert.equal(await cascade.locator('#freeLeft').innerText(), '0');
  assert.equal(await cascade.locator('#cascadeMultiplier').innerText(), '6×');
  assert.equal(await cascade.locator('#total').innerText(), '32');
  assert.equal(await cascade.locator('#balance').innerText(), '1,022');
  await cascade.getByRole('button', { name: 'Next winning group' }).click();
  assert.match(
    await cascade.locator('#lineDetail').innerText(),
    /Base spin · 7 × Ugly Cap/,
  );
  for (const width of [320, 390, 1280]) {
    await cascade.setViewportSize({ width, height: 844 });
    assert(
      await cascade
        .locator('.cascade-edition')
        .evaluate((cabinet) => cabinet.scrollWidth <= cabinet.clientWidth + 1),
    );
  }
  await cascade.evaluate(() => window.disposeMaw());
  assert.deepEqual(cascadeApiRequests, []);
  assert.deepEqual(cascadeErrors, []);
  console.log(
    'Maw Cascade fixture: PASS (anywhere groups, precise clear and gravity, five free spins, accumulating multiplier, settlement, review, no API calls)',
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
