import { db } from '../../src/server/db';
import { authHash } from '../../src/server/auth';
import { rebuildSubject } from '../../src/server/progression-engine';
import { rebuildCollection } from '../../src/server/dex-engine';
import { progressionView } from '../../src/server/progression';
import { randomBytes, createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { RULESET } from '../../src/domain/progression';
import { COLLECTION_RULESET } from '../../src/domain/dex';
import { stubArtwork } from './artwork-fixture';
export async function phase6WebTests(
  base: string,
  check: (v: unknown, m: string) => void,
  browserTests: boolean,
) {
  const c = await db().collector.findUniqueOrThrow({
      where: { slug: 'sharing-test' },
    }),
    token = randomBytes(32).toString('hex');
  await db().collector.update({
    where: { id: c.id },
    data: { onboardingCompletedAt: new Date() },
  });
  await db().authSession.create({
    data: {
      tokenHash: authHash(token),
      collectorId: c.id,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const cookie = 'uglydex_session=' + token;
  const shortcut = '/squig/4202/collector-card';
  const anonymousShortcut = await fetch(base + shortcut, {
    redirect: 'manual',
  });
  check(
    anonymousShortcut.status === 307 &&
      anonymousShortcut.headers.get('location') === '/connect',
    'collector-card shortcut requires sign-in',
  );
  const ownerShortcut = await fetch(base + shortcut, {
    redirect: 'manual',
    headers: { Cookie: cookie },
  });
  check(
    ownerShortcut.status === 307 &&
      ownerShortcut.headers.get('location') ===
        '/share?kind=passport&entity=4202&format=trading-card',
    'owner shortcut opens preselected trading card',
  );
  check(
    (
      await fetch(base + '/squig/4201/collector-card', {
        headers: { Cookie: cookie },
      })
    ).status === 404,
    'shortcut rechecks ownership after sale',
  );
  check(
    (
      await fetch(base + '/squig/0/collector-card', {
        headers: { Cookie: cookie },
      })
    ).status === 404,
    'shortcut rejects invalid token',
  );

  await rebuildCollection(c.id);
  await rebuildSubject('COLLECTOR', c.id);
  const progress = await progressionView('COLLECTOR', c.id);
  const earned =
    progress?.status === 'ready'
      ? progress.cards.filter((a) => a.unlocked)
      : [];
  await db().collector.update({
    where: { id: c.id },
    data: {
      featuredAchievementIds: earned
        .slice(0, 4)
        .map((a) => RULESET + ':' + a.key),
      featuredSetIds: [COLLECTION_RULESET + ':first-specimen'],
      selectedTitleId: earned.find((a) => a.title)
        ? RULESET + ':' + earned.find((a) => a.title)!.key
        : null,
    },
  });
  const post = (
    body: unknown,
    authenticated = true,
    origin = process.env.PUBLIC_BASE_URL,
  ) =>
    fetch(base + '/api/settings/galleries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin!,
        ...(authenticated ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  const input = {
    slug: 'web-exhibition',
    name: 'A Beautiful Disaster',
    description: 'Four walls. A few favourite freaks.',
    visibility: 'PUBLIC',
    layout: 'EXHIBITION',
    featured: true,
    items: [
      {
        tokenId: 4202,
        caption: '<script>window.GALLERY_XSS=1</script>',
        section: 'The first room',
      },
      { tokenId: 4203, caption: 'Still strange.', section: 'The first room' },
    ],
  };
  check((await post(input, false)).status === 401, 'gallery API requires auth');
  check(
    (await post(input, true, 'https://evil.invalid')).status === 400,
    'gallery API origin protection',
  );
  const created = await post(input);
  check(created.ok, 'gallery API create');
  const gallery = await created.json();
  const url = '/collector/sharing-test/gallery/web-exhibition';
  let response = await fetch(base + url);
  check(response.ok, 'public gallery HTTP');
  let html = await response.text();
  check(
    html.includes('A Beautiful Disaster') &&
      html.includes('og:image') &&
      html.includes('canonical'),
    'gallery canonical OG',
  );
  check(
    html.includes('property="og:title" content="A Beautiful Disaster"') &&
      html.includes(
        'name="description" content="Four walls. A few favourite freaks."',
      ) &&
      html.includes(
        'rel="canonical" href="' + process.env.PUBLIC_BASE_URL + url + '"',
      ) &&
      html.includes(
        'property="og:image" content="' +
          process.env.PUBLIC_BASE_URL +
          '/api/share?kind=gallery',
      ) &&
      html.includes('name="twitter:card" content="summary_large_image"'),
    'gallery exact public title, description, canonical URL and dynamic social image',
  );
  check(
    !html.includes('PRIVATE_EVIDENCE') && !html.includes(c.id),
    'gallery public HTML excludes internal evidence and IDs',
  );
  check(
    (await fetch(base + '/admin/sharing')).status === 404,
    'sharing diagnostics admin only',
  );
  check(
    (
      await fetch(
        base + '/api/share?entity=sharing-test&image=http://127.0.0.1',
      )
    ).status === 400,
    'share SSRF query rejected',
  );
  check(
    (await fetch(base + '/api/share?kind=squig&entity=4445')).status === 404,
    'invalid token image',
  );
  check(
    (await fetch(base + '/api/share?entity=sharing-private')).status === 404,
    'private card endpoint',
  );
  for (const kind of [
    'collector',
    'completion',
    'trophy',
    'collage',
    'squig',
    'passport',
    'gallery',
    'set',
    'achievement',
  ]) {
    const p = await progressionView('COLLECTOR', c.id);
    const achievement =
      p?.status === 'ready' ? p.cards.find((a) => a.unlocked)?.key : undefined;
    const params = new URLSearchParams({
      kind,
      entity: ['squig', 'passport'].includes(kind) ? '4202' : 'sharing-test',
      ...(kind === 'gallery'
        ? { key: 'web-exhibition' }
        : kind === 'set'
          ? { key: 'first-specimen' }
          : kind === 'achievement'
            ? { key: achievement! }
            : {}),
    });
    response = await fetch(base + '/api/share?' + params);
    check(response.ok, 'render endpoint ' + kind);
    const bytes = Buffer.from(await response.arrayBuffer());
    check(
      bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      'PNG endpoint ' + kind,
    );
    check(
      response.headers.get('cache-control')?.includes('no-store'),
      'private cache policy ' + kind,
    );
    if (kind === 'squig' || kind === 'collage')
      await writeFile('.data/phase6-' + kind + '-live.png', bytes);
  }
  response = await fetch(
    base + '/api/share?entity=sharing-test&download=1&ratio=square',
  );
  check(
    response.headers.get('content-disposition')?.includes('attachment'),
    'PNG download attachment',
  );
  await db().collector.update({
    where: { id: c.id },
    data: { isPublic: false },
  });
  check(
    (await fetch(base + '/api/share?entity=sharing-test')).status === 404,
    'cached image revoked after profile private',
  );
  check(
    (await fetch(base + url)).status === 404,
    'private profile hides gallery route',
  );
  html = await (await fetch(base + '/collector/sharing-test')).text();
  check(
    html.includes('noindex') && !html.includes(c.displayName!),
    'private profile metadata omits personalized identity',
  );
  response = await fetch(base + '/api/share?entity=sharing-test&preview=1', {
    headers: { Cookie: cookie },
  });
  check(response.ok, 'authenticated private card preview');
  check(
    (await fetch(base + '/api/share?entity=sharing-test&preview=1')).status ===
      404,
    'anonymous cannot request private preview',
  );
  await db().collector.update({
    where: { id: c.id },
    data: { isPublic: true },
  });
  await db().collectorGallery.update({
    where: { id: gallery.id },
    data: { visibility: 'PRIVATE' },
  });
  check(
    (
      await fetch(
        base + '/api/share?kind=gallery&entity=sharing-test&key=web-exhibition',
      )
    ).status === 404,
    'cached gallery image revoked after privacy transition',
  );
  await db().collectorGallery.update({
    where: { id: gallery.id },
    data: { visibility: 'UNLISTED' },
  });
  html = await (await fetch(base + url)).text();
  check(html.includes('noindex'), 'unlisted gallery noindex');
  check(
    (
      await fetch(
        base + '/api/share?kind=gallery&entity=sharing-test&key=web-exhibition',
      )
    ).ok,
    'unlisted gallery image direct URL',
  );
  await db().collectorGallery.update({
    where: { id: gallery.id },
    data: { visibility: 'PUBLIC' },
  });
  await db().collector.update({
    where: { id: c.id },
    data: { collectionVisibility: 'HIDDEN' },
  });
  html = await (
    await fetch(base + '/collector/sharing-test/collection')
  ).text();
  check(
    html.includes('keeps their collection private'),
    'hidden collection page',
  );
  response = await fetch(base + '/api/share?entity=sharing-test', {
    headers: { Cookie: cookie },
  });
  check(
    response.ok,
    'signed-in public card keeps the same projection during final privacy check',
  );
  response = await fetch(base + '/api/share?entity=sharing-test&preview=1', {
    headers: { Cookie: cookie },
  });
  check(response.ok, 'owner explicitly previews hidden collection artwork');
  await db().collector.update({
    where: { id: c.id },
    data: { collectionVisibility: 'FULL' },
  });
  if (browserTests) {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
      });
      await context.addCookies([
        { name: 'uglydex_session', value: token, url: base },
      ]);
      const page = await context.newPage();
      // Test server is loopback HTTP; production origin stays HTTPS. Foreign origins are tested above.
      await page.route(base + '/api/**', async (route) => {
        const response = await route.fetch({
          headers: {
            ...(await route.request().allHeaders()),
            origin: process.env.PUBLIC_BASE_URL!,
          },
        });
        await route.fulfill({ response });
      });
      await stubArtwork(page);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const path of [
        '/collector/sharing-test',
        url,
        '/share?kind=collage&entity=sharing-test',
        '/share?kind=set&entity=sharing-test&key=first-specimen',
        '/squig/4202',
      ]) {
        await page.goto(base + path);
        await page.locator('h1').waitFor();
        check(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
          'mobile no overflow ' + path,
        );
        if (path === url) {
          check(
            !(await page.evaluate(() => Reflect.get(window, 'GALLERY_XSS'))),
            'gallery captions cannot execute HTML',
          );
          const luminance = (color: string) => {
            const channels = color
              .match(/[\d.]+/g)!
              .slice(0, 3)
              .map(Number);
            const linear = channels.map((channel) => {
              const value = channel / 255;
              return value <= 0.04045
                ? value / 12.92
                : ((value + 0.055) / 1.055) ** 2.4;
            });
            return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
          };
          const contrast = await page.evaluate(() => {
            const showcase = document.querySelector('.personal-showcase')!;
            const original = showcase.className;
            try {
              return ['green', 'bone', 'violet', 'amber'].map((accent) => {
                showcase.className =
                  original.replace(/accent-\S+/g, '') + ' accent-' + accent;
                const colors = [
                  ...showcase.querySelectorAll('.eyebrow, .text-link'),
                ].map((label) => {
                  let parent: Element | null = label;
                  let background = 'rgba(0, 0, 0, 0)';
                  while (parent && background === 'rgba(0, 0, 0, 0)') {
                    background = getComputedStyle(parent).backgroundColor;
                    parent = parent.parentElement;
                  }
                  return {
                    foreground: getComputedStyle(label).color,
                    background,
                  };
                });
                return {
                  accent,
                  colors,
                };
              });
            } finally {
              showcase.className = original;
            }
          });
          for (const result of contrast) {
            const ratios = result.colors.map(({ foreground, background }) => {
              const text = luminance(foreground),
                surface = luminance(background);
              return (
                (Math.max(text, surface) + 0.05) /
                (Math.min(text, surface) + 0.05)
              );
            });
            const minimum = Math.min(...ratios);
            check(
              ratios.length > 0 && minimum >= 4.5,
              `gallery ${result.accent} labels meet normal-text contrast (${minimum.toFixed(2)}:1)`,
            );
          }
          await page.screenshot({
            path: '.data/phase6-gallery-mobile.png',
            fullPage: true,
          });
        }
      }
      await page.goto(base + '/collection?q=4202');
      // Album view opens the Field Guide viewer; owned-card shortcut lives
      // in Compact view. Verify both entry points independently.
      const openFieldGuide = page.locator('[data-open-card="4202"]').first();
      await openFieldGuide.waitFor();
      await page.screenshot({
        path: '.data/collector-card-grid-mobile.png',
        fullPage: true,
      });
      await openFieldGuide.click();
      const fieldGuide = page.getByRole('dialog', { name: 'Squig #4202' });
      await fieldGuide.waitFor();
      check(
        await fieldGuide
          .getByRole('button', { name: 'Card motion off', exact: true })
          .isVisible(),
        'Field Guide card motion is off by default',
      );
      check(
        (await fieldGuide
          .locator('.album-viewer-card .squig-spin-rotor')
          .evaluate((el) => getComputedStyle(el).animationName)) === 'none',
        'Field Guide card has no automatic 360 rotation',
      );
      const frontDownload = page.waitForEvent('download');
      await fieldGuide
        .getByRole('button', { name: 'Download front PNG', exact: true })
        .click();
      check(
        (await frontDownload).suggestedFilename() ===
          'squigs-reloaded-4202-trading-card.png',
        'Field Guide downloads the owner-authorized front PNG directly',
      );
      await fieldGuide.getByRole('button', { name: 'Close ×' }).click();
      await page
        .getByRole('button', { name: '▤ Compact', exact: true })
        .click();
      const ownerCard = page
        .getByRole('link', {
          name: 'Download Collector Card for Squig #4202',
          exact: true,
        })
        .first();
      await ownerCard.waitFor();
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        'owned-card shortcut fits compact mobile rows',
      );
      await page.screenshot({
        path: '.data/collector-card-compact-mobile.png',
        fullPage: true,
      });
      await ownerCard.click();
      const directPreview = page.getByRole('img', {
        name: 'Squigs Reloaded trading card preview',
        exact: true,
      });
      await directPreview.waitFor();
      check(
        await directPreview.evaluate(async (node) => {
          const img = node as HTMLImageElement;
          await img.decode();
          return img.naturalWidth === 1500 && img.naturalHeight === 2100;
        }),
        'owned shortcut automatically generates full collector card',
      );
      const directDownload = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Download PNG', exact: true })
        .click();
      check(
        (await directDownload).suggestedFilename() ===
          'squigs-reloaded-4202-trading-card.png',
        'owned shortcut downloads the selected Squig collector card',
      );
      await page.screenshot({
        path: '.data/collector-card-ready-mobile.png',
        fullPage: true,
      });
      await page.goto(base + '/collection/discovered?q=4201');
      check(
        (await page
          .getByRole('link', {
            name: 'Download Collector Card for Squig #4201',
            exact: true,
          })
          .count()) === 0,
        'previously owned card has no download shortcut',
      );
      await page.goto(base + '/squig/4202');
      check(
        (await page
          .getByRole('link', {
            name: 'Download Collector Card for Squig #4202',
            exact: true,
          })
          .count()) === 1,
        'owned Passport includes collector card shortcut',
      );
      let imageRequests = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/api/share') imageRequests++;
      });
      await page.goto(base + '/squig/4202');
      await page
        .getByRole('button', { name: 'Share image ↗', exact: true })
        .click();
      await page
        .getByRole('img', { name: 'UglyDex share card preview' })
        .waitFor();
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        'mobile share panel fits',
      );
      await page.evaluate(
        "Object.defineProperty(navigator,'share',{configurable:true,value:async function(payload){window.nativeSharePayload={url:payload.url,text:payload.text};}})",
      );
      await page
        .getByRole('button', { name: 'Share link', exact: true })
        .click();
      check(
        await page.evaluate(() =>
          String(Reflect.get(window, 'nativeSharePayload')?.url).endsWith(
            '/squig/4202',
          ),
        ),
        'native share receives canonical public URL',
      );
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download PNG' }).click();
      check(
        (await downloaded).suggestedFilename() === 'uglydex.png',
        'browser PNG download',
      );
      check(
        imageRequests === 1,
        'preview and download use a single PNG request',
      );
      // A string keeps tsx's function-name helpers out of the browser realm.
      await page.evaluate(`
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: function() { return true; } });
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: async function(payload) {
            window.nativeFilePayload = {
              count: payload.files?.length,
              type: payload.files?.[0]?.type,
              active: navigator.userActivation.isActive,
            };
          },
        });
      `);
      await page
        .getByRole('button', { name: 'Prepare image to share', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Share image', exact: true })
        .click();
      check(
        await page.evaluate(() => {
          const payload = Reflect.get(window, 'nativeFilePayload');
          return (
            payload?.count === 1 &&
            payload?.type === 'image/png' &&
            payload?.active
          );
        }),
        'native PNG share runs from an active user gesture',
      );
      await page.screenshot({
        path: '.data/phase6-share-mobile.png',
        fullPage: true,
      });
      await page.getByLabel('Share format').selectOption('trading-card');
      const tradingPreview = page.getByRole('img', {
        name: 'Squigs Reloaded trading card preview',
      });
      await tradingPreview.waitFor();
      check(
        await tradingPreview.evaluate(async (img) => {
          const image = img as HTMLImageElement;
          await image.decode();
          return image.naturalWidth === 1500 && image.naturalHeight === 2100;
        }),
        'trading-card PNG has exact portrait dimensions',
      );
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        'mobile trading-card panel fits',
      );
      check(
        (await page.getByLabel('Shape', { exact: true }).count()) === 0,
        'trading card hides social shape choices',
      );
      const cardDownload = page.waitForEvent('download');
      await page
        .getByRole('button', { name: 'Download PNG', exact: true })
        .click();
      check(
        (await cardDownload).suggestedFilename() ===
          'squigs-reloaded-4202-trading-card.png',
        'trading card downloads named file',
      );
      check(
        imageRequests === 3,
        'trading export rechecks permission on download',
      );
      await page.screenshot({
        path: '.data/trading-card-mobile.png',
        fullPage: true,
      });
      await page.getByLabel('Share format').selectOption('standard');
      await page
        .getByRole('img', { name: 'UglyDex share card preview' })
        .waitFor();
      check(
        (await page.getByLabel('Shape', { exact: true }).count()) === 1,
        'switching back restores social controls',
      );
      await page.goto(base + '/settings/galleries');
      await page
        .getByLabel('Gallery name', { exact: true })
        .fill('Mobile Freaks');
      await page
        .getByLabel('Gallery slug', { exact: true })
        .fill('mobile-freaks');
      await page.getByLabel('Add Squig', { exact: true }).fill('4202');
      await page
        .getByRole('button', { name: 'Add Squig', exact: true })
        .click();
      check(
        await page
          .locator('.settings-form')
          .evaluate((form) => (form as HTMLFormElement).checkValidity()),
        'gallery editor native validity',
      );
      const saveResponse = page.waitForResponse(
        (r) =>
          r.url() === base + '/api/settings/galleries' &&
          r.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Save gallery', exact: true })
        .click();
      const saveResult = await saveResponse;
      check(
        saveResult.ok(),
        'gallery editor response ' +
          saveResult.status() +
          ' ' +
          (await saveResult.text()),
      );
      await page.screenshot({
        path: '.data/phase6-editor-debug.png',
        fullPage: true,
      });
      await page.waitForURL(/settings\/galleries\?edit=/);
      await page
        .getByRole('button', { name: 'Delete gallery', exact: true })
        .waitFor();
      check(true, 'mobile gallery editor saves');
      await page.getByLabel('Add Squig', { exact: true }).fill('4203');
      await page
        .getByRole('button', { name: 'Add Squig', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Move Squig 4203 up', exact: true })
        .click();
      check(
        (
          await page.locator('.gallery-edit-list li').first().textContent()
        )?.includes('Squig #4203'),
        'accessible gallery ordering',
      );
      const reordered = page.waitForResponse(
        (r) =>
          r.url() === base + '/api/settings/galleries' &&
          r.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Save gallery', exact: true })
        .click();
      check((await reordered).ok(), 'keyboard reordered gallery persists');
      await page.goto(base + '/settings/sharing');
      await page.getByLabel('Card', { exact: true }).selectOption('collage');
      await page.getByRole('button', { name: 'Share ↗', exact: true }).click();
      check(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        'mobile collage studio fits',
      );
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(base + url);
      await page.screenshot({
        path: '.data/phase6-gallery-desktop.png',
        fullPage: true,
      });
      await page.goto(base + '/collector/sharing-test');
      await page.screenshot({
        path: '.data/phase6-showcase-desktop.png',
        fullPage: true,
      });
      const setImages = page.locator('.trophy-grid a[href*="kind=set"] img');
      check(
        (await setImages.count()) > 0,
        'fixture displays earned set artwork',
      );
      for (const icon of await setImages.all()) {
        await icon.scrollIntoViewIfNeeded();
        check(
          await icon.evaluate(async (img: HTMLImageElement) => {
            await img.decode();
            return (
              new URL(img.currentSrc).pathname.startsWith(
                '/icons/sets-preview/',
              ) && img.naturalWidth > 0
            );
          }),
          'public trophy cabinet set artwork decodes',
        );
      }
      await page
        .getByRole('button', { name: /^Share (my )?profile ↗$/ })
        .click();
      const dialog = page.getByRole('dialog', { name: /Share .*profile/ });
      await dialog
        .locator('img')
        .evaluate((img: HTMLImageElement) => img.decode());
      const shareLink = dialog.getByRole('link', { name: 'Post on X' });
      const intent = new URL((await shareLink.getAttribute('href'))!);
      check(
        new URL(intent.searchParams.get('url')!).pathname ===
          '/collector/sharing-test',
        'profile share uses the public collector route',
      );
      await page.getByRole('button', { name: 'Copy profile link' }).click();
      await page
        .locator('.ex-share [role="status"]')
        .filter({ hasText: /Profile link copied|collector\/sharing-test/ })
        .waitFor();
      await dialog.getByRole('button', { name: 'Close share preview' }).click();
      check(
        (
          await page
            .getByRole('link', { name: /Inspect .*Collector Card/ })
            .getAttribute('href')
        )?.endsWith('#interactive-card') === true,
        'public showcase opens original card inspection',
      );
      await page
        .getByRole('link', { name: 'Completed sets & progress' })
        .click();
      await page.waitForURL('**/collector/sharing-test/sets');
      for (const selector of [
        '.set-tile .set-badge-label img',
        'table .set-badge-label img',
      ]) {
        const badge = page.locator(selector).first();
        await badge.scrollIntoViewIfNeeded();
        check(
          await badge.evaluate(async (img: HTMLImageElement) => {
            await img.decode();
            return (
              new URL(img.currentSrc).pathname.startsWith(
                '/icons/sets-preview/',
              ) && img.naturalWidth === 128
            );
          }),
          'completed sets and progress serves real badge artwork in ' +
            selector,
        );
      }
      check(
        (await page
          .locator('.set-badge-label')
          .filter({ hasText: '???' })
          .locator('img')
          .count()) === 0,
        'unrevealed sets omit identifying artwork',
      );
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(base + '/collector/sharing-test');
        check(
          await page
            .getByRole('heading', {
              name: 'Achievements & current Set Cards.',
              exact: true,
            })
            .isVisible(),
          'earned trophy case visible at width ' + width,
        );
        check(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          'showcase fits width ' + width,
        );
        if (width === 390)
          await page.screenshot({
            path: '.data/phase6-showcase-mobile.png',
            fullPage: true,
          });
      }
      for (const layout of ['GRID', 'COMPACT'] as const) {
        await db().collectorGallery.update({
          where: { id: gallery.id },
          data: { layout },
        });
        await page.setViewportSize({ width: 320, height: 844 });
        await page.goto(base + url);
        check(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          'gallery layout fits narrow mobile ' + layout,
        );
      }
      check(errors.length === 0, 'Phase6 browser has no runtime errors');
      await context.close();
    } finally {
      await browser.close();
    }
  }
  const bucket = Math.floor(Date.now() / 60000);
  const keys = [bucket, bucket + 1].map((n) =>
    createHash('sha256')
      .update('share:global:' + n)
      .digest('hex'),
  );
  for (const key of keys)
    await db().rateLimitBucket.upsert({
      where: { key },
      create: { key, count: 120, expiresAt: new Date(Date.now() + 120000) },
      update: { count: 120 },
    });
  response = await fetch(base + '/api/share?entity=sharing-test');
  check(
    response.status === 429 && response.headers.get('retry-after') === '60',
    'share endpoint enforces shared rate budget with retry guidance',
  );
  await db().rateLimitBucket.deleteMany({ where: { key: { in: keys } } });
  const admin = await db().externalIdentity.findFirstOrThrow({
    where: { externalId: '333333333333333333', authenticatedAt: { not: null } },
    select: { collectorId: true },
  });
  const adminToken = randomBytes(32).toString('hex');
  await db().authSession.create({
    data: {
      tokenHash: authHash(adminToken),
      authMethod: 'DISCORD_OAUTH',
      credentialFingerprint: authHash('DISCORD_OAUTH:333333333333333333'),
      collectorId: admin.collectorId,
      expiresAt: new Date(Date.now() + 60000),
    },
  });
  response = await fetch(
    base + '/admin/sharing?kind=collector&entity=sharing-test',
    {
      headers: { Cookie: 'uglydex_session=' + adminToken },
    },
  );
  html = await response.text();
  check(
    response.ok &&
      html.includes('Recent render health') &&
      html.includes('Open permitted PNG') &&
      html.includes('noindex'),
    'authenticated sharing diagnostics and public preview tool',
  );
}
