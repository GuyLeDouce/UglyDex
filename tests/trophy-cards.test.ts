import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  achievementTrophy,
  achievementTiers,
  setTrophy,
} from '../src/domain/trophy-card';
import { shareSchema } from '../src/domain/sharing';
import { TrophyCardFace } from '../src/components/trophy-card-face';
import { TrophyAlbum } from '../src/components/trophy-album';
import { renderTrophyCard } from '../src/server/trophy-card-render';
const identity = { collector: 'GuyLeDouce', avatarTokenId: null };
const earned = {
  key: 'collector-wins-25',
  name: 'Certified Menace',
  description: 'Win 25 confirmed Squig Duels.',
  tier: 'Epic',
  unlocked: true,
  badge: {
    key: 'collector-wins-25',
    name: 'Certified Menace',
    url: '/achievements/collector/certified-menace.png',
    subject: 'COLLECTOR' as const,
    status: 'earned' as const,
  },
};
it('accepts only single collector achievement or set trophy requests', () => {
  for (const kind of ['achievement', 'set'])
    expect(
      shareSchema.safeParse({
        kind,
        entity: 'guyledouce',
        key: 'collector-wins-25',
        format: 'trophy-card',
      }).success,
    ).toBe(true);
  for (const spec of [
    { kind: 'squig', entity: '1', key: 'squig-duels-1' },
    { kind: 'collector', entity: 'guyledouce' },
    { kind: 'achievement', entity: 'guyledouce' },
    {
      kind: 'achievement',
      entity: 'guyledouce',
      key: 'a',
      achievements: 'a,b',
    },
  ])
    expect(
      shareSchema.safeParse({ ...spec, format: 'trophy-card' }).success,
    ).toBe(false);
});
it('never turns locked, pending, hidden or Squig awards into collector cards', () => {
  expect(
    achievementTrophy({ ...earned, unlocked: false }, identity),
  ).toBeNull();
  expect(
    achievementTrophy({ ...earned, badge: { status: 'hidden' } }, identity),
  ).toBeNull();
  expect(
    achievementTrophy(
      { ...earned, badge: { ...earned.badge, status: 'pending' } },
      identity,
    ),
  ).toBeNull();
  expect(
    achievementTrophy(
      { ...earned, badge: { ...earned.badge, subject: 'SQUIG' } },
      identity,
    ),
  ).toBeNull();
});
it('maps set difficulty to card finish while preserving completion mode', () => {
  const set = {
    key: 'og-curious',
    name: 'OG Curious',
    description: 'Discover an OG Squig.',
    difficulty: 'Easy',
    complete: true,
    revealed: true,
    mode: 'CURRENT_HOLDING',
  };
  const card = setTrophy(set, identity)!;
  expect(card.classification).toBe('Easy');
  expect(card.rarity).toBe('common');
  for (const [difficulty, rarity] of Object.entries({
    Easy: 'common',
    Medium: 'rare',
    Hard: 'epic',
    Insane: 'legendary',
  }))
    expect(setTrophy({ ...set, difficulty }, identity)?.rarity).toBe(rarity);
  expect(card.status).toBe('CURRENT HOLDING COMPLETE');
  expect(
    setTrophy({ ...set, mode: 'HISTORICAL_DISCOVERY' }, identity),
  ).toBeNull();
  expect(setTrophy({ ...set, complete: false }, identity)).toBeNull();
  expect(setTrophy({ ...set, revealed: false }, identity)).toBeNull();
  expect(setTrophy({ ...set, mode: 'CURRENT_HOLDING' }, identity)?.status).toBe(
    'CURRENT HOLDING COMPLETE',
  );
});
it('uses the common blue card back for Achievements and Completed Sets in the album', () => {
  const achievement = achievementTrophy(earned, identity)!;
  const completedSet = setTrophy(
    {
      key: 'og-curious',
      name: 'OG Curious',
      description: 'Discover an OG Squig.',
      difficulty: 'Easy',
      complete: true,
      revealed: true,
      mode: 'CURRENT_HOLDING',
    },
    identity,
  )!;
  const html = renderToStaticMarkup(
    createElement(TrophyAlbum, {
      shareOrigin: 'https://uglydex.com',
      cards: [achievement, completedSet],
      locked: [],
      slug: 'guyledouce',
      pendingAchievements: false,
      pendingSets: false,
    }),
  );
  const cards =
    html.match(/<button[^>]*class="trophy-album-card"[\s\S]*?<\/button>/g) ??
    [];
  expect(cards).toHaveLength(2);
  for (const card of cards) {
    expect(card).toContain('squig-spin inline-card-turn');
    expect(card).toContain('squig-spin-rotor');
    expect(card).toContain('trophy-card-face');
  }
  expect(cards[0]).toContain('Certified Menace');
  expect(cards[0]).toContain('/achievement-art/collector-wins-25.webp');
  expect(cards[1]).toContain('OG Curious');
  expect(existsSync('public/card-backs/standard-blue.webp')).toBe(true);
  const style = readFileSync('src/app/collection-album.css', 'utf8');
  expect(style).toContain('.squig-spin-rotor::after {');
  expect(style).toContain("url('/card-backs/standard-blue.webp')");
});

it('renders every existing rarity to a real, full-resolution PNG with no earned date', async () => {
  mkdirSync('.data/design', { recursive: true });
  for (const tier of achievementTiers) {
    const card = achievementTrophy({ ...earned, tier }, identity)!;
    expect(card.rarity).toBe(tier.toLowerCase());
    const html = renderToStaticMarkup(createElement(TrophyCardFace, { card }));
    expect(html).toContain('Certified Menace');
    expect(html).toContain('GuyLeDouce');
    expect(html).not.toMatch(/Qualified|Earned on|Completed on|2026/);
    const png = Buffer.from(await (await renderTrophyCard(card)).arrayBuffer());
    const metadata = await sharp(png).metadata();
    expect(metadata.width).toBe(1500);
    expect(metadata.height).toBe(2100);
    expect(png.length).toBeGreaterThan(100000);
    writeFileSync(`.data/design/trophy-${tier.toLowerCase()}.png`, png);
  }
}, 60000);

it('renders set icons as the main artwork in every difficulty finish', async () => {
  for (const [difficulty, key] of Object.entries({
    Easy: 'og-curious',
    Medium: 'elf-research',
    Hard: 'portal-tour',
    Insane: 'legend-lore',
  })) {
    const card = setTrophy(
      {
        key,
        name: 'Completed ' + difficulty + ' Set',
        description: 'A confirmed collector accomplishment.',
        difficulty,
        complete: true,
        revealed: true,
        mode: 'CURRENT_HOLDING',
      },
      identity,
    )!;
    expect(card.badgeUrl).toBe('/icons/sets/' + key + '.png');
    const html = renderToStaticMarkup(createElement(TrophyCardFace, { card }));
    expect(html).toContain(
      card.badgeUrl.replace('/icons/sets/', '/icons/sets-card/'),
    );
    expect(html).not.toContain('image-rendering:pixelated');
    expect(html).not.toContain('deep-in-the-dex.png');
    expect(html).not.toContain('Set emblem');
    expect(html).not.toMatch(/Earned on|Completed on|2026/);
    const png = Buffer.from(await (await renderTrophyCard(card)).arrayBuffer());
    expect(await sharp(png).metadata()).toMatchObject({
      width: 1500,
      height: 2100,
    });
    writeFileSync(
      '.data/design/trophy-set-' + difficulty.toLowerCase() + '.png',
      png,
    );
  }
}, 60000);
