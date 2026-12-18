import { it, expect } from 'vitest';
import sharp from 'sharp';
import { renderShare } from '../src/server/share-render';
import { profileImage, shareSchema } from '../src/domain/sharing';
import { profileChoices } from '../src/domain/profile-challenge';

it('only offers a challenge with distinct visible scores and artwork', () => {
  const cards = [750, 750, null, 900, 950, 880].map((uglyPoints, tokenId) => ({
    tokenId,
    image: 'example',
    uglyPoints,
  }));
  expect(profileChoices(cards.slice(0, 3))).toEqual([]);
  expect(
    profileChoices([...cards.slice(0, 3), { ...cards[3], image: null }]),
  ).toEqual([]);
  expect(
    profileChoices(cards)
      .map((c) => c.points)
      .sort(),
  ).toEqual([750, 900, 950]);
  expect(profileChoices(cards)).toEqual(
    profileChoices(
      cards
        .slice()
        .reverse()
        .filter((c) => [0, 3, 4].includes(c.tokenId)),
    ),
  );
});
it('keeps wallet and square exports separate', () => {
  expect(profileImage('holder', true)).not.toContain('profile-poster');
  expect(profileImage('holder', false)).toContain('profile-poster');
  for (const args of [
    { kind: 'squig', entity: '14' },
    { kind: 'collector', entity: 'holder', ratio: 'square' },
  ])
    expect(
      shareSchema.safeParse({ ...args, format: 'profile-poster' }).success,
    ).toBe(false);
});
it.each([0, 1, 2, 3])(
  'renders a landscape profile with %i portraits',
  async (count) => {
    const tokens = [210, 328, 2748].slice(0, count);
    const art: Record<number, string> = {};
    for (const id of tokens)
      art[id] =
        'data:image/png;base64,' +
        (
          await sharp('public/arcade/' + id + '.webp')
            .png()
            .toBuffer()
        ).toString('base64');
    const res = await renderShare(
      {
        title:
          count === 2
            ? 'A very long collector name with spaces'
            : 'Guy LeDouce',
        description: '',
        eyebrow: '',
        stats: [],
        badges: [],
        tokens,
        path: '/collector/test',
        indexable: true,
        profilePoster: true,
        collectorLayout: {
          avatar: null,
          level: 12,
          completion: 38.5,
          squigs: count,
          discovered: null,
          sets: [],
        },
      },
      { ratio: 'landscape', template: 'clean' },
      art,
    );
    const bytes = Buffer.from(await res.arrayBuffer());
    if (process.env.POSTER_CHECK)
      await sharp(bytes)
        .resize(760)
        .toFile('/tmp/poster' + count + '.png');
    expect(await sharp(bytes).metadata()).toMatchObject({
      width: 1200,
      height: 630,
    });
  },
);
