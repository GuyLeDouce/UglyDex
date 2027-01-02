import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/admin/machine/share/route';
import { machineChannel, postLink } from '@/domain/machine-share';
import { adminActor } from '@/server/admin';
import {
  collectorComplete,
  creditShare,
  tweetGallery,
  tweetOutcome,
  tweetText,
  shareText,
} from '@/app/admin/machine/weekly';
import { fresh, spin } from '@/app/admin/machine/demo';

vi.mock('@/server/admin', () => ({
  adminActor: vi.fn(async () => 'collector:demo'),
}));
vi.mock('@/server/auth', () => ({
  requireOrigin: (r: Request) => {
    if (r.headers.get('origin') !== 'https://uglydex.com') throw Error();
  },
  rateLimit: vi.fn(),
}));
const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(async () => ({ id: '1' })),
  update: vi.fn(),
}));
vi.mock('@/server/db', () => ({
  db: () => ({
    operationalAudit: mocks,
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({ $executeRaw: vi.fn(), operationalAudit: mocks }),
  }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const url = 'https://x.com/example/status/1234567890123456789';
const send = (data: object, origin = 'https://uglydex.com') =>
  POST(
    new Request('https://uglydex.com/api/admin/machine/share', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify({ profile: 0, week: 1, ...data }),
    }),
  );
const publish = { action: 'publish', channel: machineChannel, url };
function setup() {
  vi.stubEnv('AGENT_DISCORD_GUILD_ID', '123456789012345678');
  vi.stubEnv('AGENT_DISCORD_BOT_TOKEN', 'test');
  const mock = vi.fn(async (path: string) => {
    if (path.endsWith('/messages'))
      return Response.json({ channel_id: machineChannel, id: '456' });
    return Response.json({
      id: machineChannel,
      guild_id: '123456789012345678',
      type: 0,
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
it('canonicalizes X links and rejects unrelated hosts and malformed links', () => {
  expect(postLink(url.replace('x.com', 'twitter.com') + '?s=20')).toEqual({
    url,
    id: '1234567890123456789',
  });
  for (const input of [
    'https://x.com@evil.test/status/1',
    url.replace('x.com', 'x.com.bad'),
    url.replace('https', 'http'),
    'https://x.com/one https://example.org',
  ])
    expect(postLink(input)).toBeNull();
});
it('rejects preparation, non-admin, foreign-origin and wrong-channel requests', async () => {
  const mock = setup();
  expect((await send({ action: 'prepare' })).status).toBe(400);
  expect((await send(publish, 'https://other.test')).status).toBe(403);
  vi.mocked(adminActor).mockResolvedValueOnce(null);
  expect((await send(publish)).status).toBe(403);
  expect((await send({ ...publish, channel: '111' })).status).toBe(400);
  expect(mock).not.toHaveBeenCalled();
});
it('accepts X links without checking tweet contents or contacting X', async () => {
  const mock = setup();
  expect(postLink(url + '/photo/1?s=20')).toEqual(postLink(url));
  expect(postLink('https://mobile.x.com/i/status/123')?.id).toBe('123');
  expect((await send({ ...publish, url: 'https://x.com/example' })).ok).toBe(
    true,
  );
  expect(mock.mock.calls.map(([path]) => path)).toEqual([
    'https://discord.com/api/v10/channels/' + machineChannel,
    'https://discord.com/api/v10/channels/' + machineChannel + '/messages',
  ]);
});
it('posts one clean link without mentions to the pinned channel and blocks repeats', async () => {
  const mock = setup();
  expect(await (await send({ ...publish, url: url + '?s=20' })).json()).toEqual(
    { sent: true },
  );
  expect(mock).toHaveBeenCalledTimes(2);
  expect(mock).toHaveBeenCalledWith(
    'https://discord.com/api/v10/channels/' + machineChannel + '/messages',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        content: '🎰 Malformed Machine • Simulated weekly winnings\n' + url,
        allowed_mentions: { parse: [] },
        nonce: 'mm1234567890123456789',
        enforce_nonce: true,
      }),
    }),
  );
  mocks.findFirst.mockResolvedValueOnce({ id: '1' });
  expect((await send(publish)).status).toBe(409);
  expect(mock.mock.calls.filter(([p]) => p.endsWith('/messages'))).toHaveLength(
    1,
  );
});
it('refuses unconfirmed delivery', async () => {
  setup()
    .mockResolvedValueOnce(
      Response.json({
        id: machineChannel,
        guild_id: '123456789012345678',
        type: 0,
      }),
    )
    .mockRejectedValueOnce(new Error('timeout'));
  expect((await send(publish)).status).toBe(502);
  expect(mocks.update).not.toHaveBeenCalled();
});
it('awards one regular simulated spin and disallows repeat awards after replay', () => {
  const g = fresh(),
    p = g.players[0];
  expect(creditShare(p, g.week)).toBe(false);
  for (let i = 0; i < 4; i++) spin(g, 0, 0, 0);
  expect(creditShare(p, g.week)).toBe(true);
  expect(p.bonus[0]).toBe(1);
  expect(spin(g, 0, 0, 0)?.cost).toBe(0);
  expect(collectorComplete(p)).toBe(true);
  expect(creditShare(p, g.week)).toBe(false);
  expect(p.score?.free).toBe(4);
});

it('matches the joke to the net CHARM result and rotates without changing the receipt', () => {
  const score = {
    week: 1,
    spent: 5000,
    won: 5000,
    paid: 1,
    free: 8,
    stars: 0,
    symbols: 3,
    unlocked: 0,
    partial: false,
  };
  for (const [won, expected] of [
    [0, 'wrecked'],
    [2500, 'wrecked'],
    [2501, 'down'],
    [4999, 'down'],
    [5000, 'even'],
    [5001, 'ahead'],
    [9999, 'ahead'],
    [10000, 'big'],
  ] as const) {
    expect(tweetOutcome({ ...score, won })).toBe(expected);
  }
  expect(tweetOutcome({ ...score, spent: 0 })).toBe('free');
  expect(tweetOutcome({ ...score, partial: true })).toBe('partial');
  for (const result of [
    score,
    { ...score, won: 10000 },
    { ...score, won: 5100 },
    { ...score, won: 2500 },
    { ...score, won: 4500 },
    { ...score, spent: 0 },
    { ...score, partial: true },
  ]) {
    const receipt = shareText(result);
    const variants = [0, 1, 2].map((i) => tweetText(result, 0, i));
    expect(new Set(variants).size).toBe(3);
    expect(tweetText({ ...result, week: 2 }, 0)).toBe(variants[1]);
    expect(tweetText(result, 1)).toBe(variants[1]);
    expect(tweetText(result, 0, 3)).toBe(variants[0]);
    for (const draft of variants) {
      expect(draft).toContain('Malformed Machine');
      expect(draft).toContain('@SquigsNFT');
      expect(draft).toContain('Simulated');
      expect(draft).not.toMatch(/UGLY-|CHARM won|SQUIG symbols/);
      expect(draft.length).toBeLessThan(260);
    }
    expect(shareText(result)).toBe(receipt);
  }
});

it('pairs every rotating draft with its matching simulated card', () => {
  expect(tweetGallery).toHaveLength(21);
  expect(new Set(tweetGallery.map((item) => item.draft)).size).toBe(21);
  const outcomes = [
    'big',
    'ahead',
    'even',
    'down',
    'wrecked',
    'free',
    'partial',
  ];
  tweetGallery.forEach(({ score, draft }, i) => {
    expect(tweetOutcome(score)).toBe(outcomes[Math.floor(i / 3)]);
    expect(draft).toBe(tweetText(score, 0, i % 3));
    expect(shareText(score)).toContain('Simulated');
  });
});
