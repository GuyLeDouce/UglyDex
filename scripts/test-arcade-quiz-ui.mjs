import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

// Exercise the real Arcade navigation and quiz without a wallet or a live bet.
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client';
 import {ArcadeShell} from './src/components/arcade-hud';
 import {InsquigniationCredits} from './src/components/insquigniation-credits';
 const active=location.search==='?active';
 const run=active?{phase:'question',bet:10,index:1,streak:1,correct:1,question:{
 category:'Squigs',prompt:'Which of these Squigs has the most Ugly Points?',options:['Pink Jacket','Green Hoodie','Blue Bandana','White Shirt']
 }}:null;
 createRoot(document.getElementById('main')).render(<ArcadeShell initial={{mode:'real',balance:1500}}>
 <div className="arcade-world arcade-machine-room" data-machine="broadcast">
 <section className="arcade-hero"><div><p className="arcade-kicker">Ugly Labs Television</p><h1>InSquigniation</h1></div>
 <nav className="arcade-controls"><a className="button" aria-current="page">Real Credits</a><a className="button">Practice</a><a className="button">Cashier</a></nav></section>
 <InsquigniationCredits initial={{balanceUnits:150000,availableBets:[10,25,50,100],revision:1,run}}/>
 </div></ArcadeShell>);`,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  plugins: [
    {
      name: 'navigation',
      setup(b) {
        b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({
          path: a.path,
          namespace: 'fixture',
        }));
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
          contents: `export default 'a'; export const usePathname=()=>'/arcade/insquigniation',useSearchParams=()=>new URLSearchParams();`,
        }));
      },
    },
  ],
});
const css = (
  await Promise.all(
    [
      'globals',
      'visual',
      'field-guide',
      'arcade/arcade',
      'arcade/concourse',
      'arcade/insquigniation/quiz',
    ].map((f) => readFile('src/app/' + f + '.css', 'utf8')),
  )
)
  .join('\n')
  .replace(/@import[^;]*;/g, '');
const browser = await chromium.launch({
  executablePath: process.env.ARCADE_TEST_CHROMIUM || undefined,
});
try {
  const page = await browser.newPage({ hasTouch: true, isMobile: true });
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><main id="main"></main><script src="/test.js"></script>`,
      });
    if (path === '/test.js')
      return route.fulfill({
        contentType: 'application/javascript',
        body: bundle.outputFiles[0].text,
      });
    if (path.startsWith('/arcade/office/'))
      return route.fulfill({ path: 'public' + path });
    return route.abort();
  });
  for (const active of [false, true]) {
    await page.goto('https://quiz-fixture.local/' + (active ? '?active' : ''));
    const target = page
      .locator(active ? '.quiz-options button' : '.quiz-primary')
      .last();
    await target.waitFor({ timeout: 5000 });
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [390, 844],
      [430, 932],
      [844, 390],
      [1366, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const box = await target.boundingBox();
      const shell = await page.locator('.ugly-arcade').boundingBox();
      if (width <= 960) assert.equal(shell.width, width);

      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      assert.ok(
        box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1,
      );
      if (height > width || active)
        assert.ok(
          box.y + box.height <= height + 1,
          'Primary action fits ' + width + 'x' + height,
        );
      const menu = page.getByRole('button', { name: 'Menu', exact: true });
      if (width === 390) {
        await menu.tap();
        await page
          .getByText('Leaderboards', { exact: true })
          .waitFor({ timeout: 2000 });
        await page.getByRole('button', { name: 'Close', exact: true }).tap();
        assert.equal(
          await page.getByText('Leaderboards', { exact: true }).isVisible(),
          false,
        );
      }
      if (width === 1366) assert.equal(await menu.isVisible(), false);
    }
  }
  console.log(
    'InSquigniation mobile and desktop layouts, menu and quiz controls passed.',
  );
} finally {
  await browser.close();
}
