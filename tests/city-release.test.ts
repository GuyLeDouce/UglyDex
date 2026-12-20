import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { expect, it } from 'vitest';
import { GET } from '../src/app/city-portrait.js/route';

it('keeps the standalone game and its extracted card portraits executable', async () => {
  const release = readFileSync('public/city-release.html', 'utf8');
  const game = release.match(/<script>([\s\S]+?)<\/script>/);
  expect(game).not.toBeNull();
  expect(new Script(game![1])).toBeInstanceOf(Script);
  const portrait = await (await GET()).text();
  expect(portrait).toContain('window.uglyCityPortrait');
  expect(new Script(portrait)).toBeInstanceOf(Script);
});
