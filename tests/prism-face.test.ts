import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import snapshot from '../data/squigs.json';
import { TradingCardFace } from '../src/components/trading-card-face';
import type { SquigCardData } from '../src/server/collections';
it('shows opal, epic and legendary foils at rest and respects reduced motion', async () => {
  const ids = [2748, 210, 328, 1497];
  const faces = ids.map((id) => {
    const r = snapshot.records.find((v) => v.tokenId === id)!;
    const item = {
      ...r,
      name: 'Squig #' + id,
      rarity: r.rarityTier,
      image: null,
      traits: Object.entries(r.traits).map(([traitType, value]) => ({
        traitType,
        value,
      })),
    } as SquigCardData;
    return (
      '<article class="album-card squig-card">' +
      renderToStaticMarkup(createElement(TradingCardFace, { item })) +
      '</article>'
    );
  });
  const css = ['globals', 'card-album', 'collection-album']
    .map((name) => readFileSync('src/app/' + name + '.css', 'utf8'))
    .join('\n')
    .replace(
      '/card-prism.svg',
      'data:image/svg+xml;base64,' +
        readFileSync('public/card-prism.svg').toString('base64'),
    );
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 414 },
      reducedMotion: 'reduce',
    });
    await page.setContent(
      '<style>' +
        css +
        ' body{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:16px; margin:0;background:#151127;--font-lilita-one:sans-serif}</style>' +
        faces.join(''),
    );
    expect(
      await page
        .locator('.trading-face')
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-prism'))),
    ).toEqual([null, 'og', 'epic', 'legendary']);
    const stock = page.locator('[data-prism] .trading-face-inner');
    expect(
      await stock.evaluateAll((nodes) =>
        nodes.every((n) =>
          getComputedStyle(n).backgroundImage.includes('svg+xml'),
        ),
      ),
    ).toBe(true);
    const active = stock.first();
    await active.hover();
    expect(
      await active.evaluate((n) => getComputedStyle(n).animationName),
    ).toBe('none');
    if (process.env.TRADING_CARD_REVIEW) {
      for (const [index, id] of ids.entries()) {
        const bytes = readFileSync('public/arcade/' + id + '.webp');
        await page
          .locator('.artwork')
          .nth(index)
          .evaluate(
            (el, src) => {
              const img = new Image();
              img.src = src;
              img.style.cssText = 'width:100%;height:100%;object-fit:contain';
              el.replaceChildren(img);
            },
            'data:image/webp;base64,' + bytes.toString('base64'),
          );
      }
      await page.screenshot({ path: '.data/prism-review.png' });
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect(
      await active.evaluate((n) => getComputedStyle(n).animationName),
    ).toBe('prism-travel');
  } finally {
    await browser.close();
  }
}, 15000);

it('moves premium title reflections during a spin even under a stationary pointer', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    await page.setContent(`<style>${readFileSync('src/app/card-album.css', 'utf8')}</style>
      <div class="album-viewer-card" data-aim>
        <div class="squig-spin-rotor">
          <div class="trading-face" data-prism="epic"><p class="trading-brand"></p></div>
        </div>
      </div>`);
    const animation = () =>
      page
        .locator('.trading-brand')
        .evaluate((el) => getComputedStyle(el).animationName);
    expect(await animation()).toBe('none');
    await page
      .locator('.album-viewer-card')
      .evaluate((el) => el.classList.add('has-motion'));
    expect(await animation()).toBe('prism-travel');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await animation()).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page
      .locator('.trading-face')
      .evaluate((el) => el.removeAttribute('data-prism'));
    expect(await animation()).toBe('none');
  } finally {
    await browser.close();
  }
}, 15000);
