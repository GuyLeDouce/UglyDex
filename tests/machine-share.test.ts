import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/admin/machine/share/route';
import { machineChannel, postLink } from '@/domain/machine-share';
import { adminActor } from '@/server/admin';
import { collectorComplete, creditShare } from '@/app/admin/machine/weekly';
import { fresh, spin } from '@/app/admin/machine/demo';

vi.mock('@/server/admin', () => ({
  adminActor: vi.fn(async () => 'collector:demo'),
}));
vi.mock('@/server/auth', () => ({
  requireOrigin: (r: Request) => {
    if (r.headers.get('origin') !== 'https://uglydex.com') throw Error();
  },
  authHash: () => 'ab1234567890',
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
    if (path.startsWith('https://publish.x.com/oembed?'))
      return Response.json({
        url,
        html: '<blockquote><p>Malformed Machine Simulated UGLY-AB1234567890</p></blockquote>',
      });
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
it('canonicalizes X links and rejects arbitrary hosts, profiles and extra paths', () => {
  expect(postLink(url.replace('x.com', 'twitter.com') + '?s=20')).toEqual({
    url,
    id: '1234567890123456789',
  });
  for (const input of [
    url + '/photo/1',
    url.replace('x.com', 'x.com.bad'),
    url.replace('https', 'http'),
    'https://x.com/admin',
  ])
    expect(postLink(input)).toBeNull();
});
it('only prepares a code on open and rejects non-admin, foreign-origin and wrong-channel requests', async () => {
  const mock = setup();
  expect((await send({ action: 'prepare' })).status).toBe(200);
  expect((await send(publish, 'https://other.test')).status).toBe(403);
  vi.mocked(adminActor).mockResolvedValueOnce(null);
  expect((await send(publish)).status).toBe(403);
  expect((await send({ ...publish, channel: '111' })).status).toBe(400);
  expect(mock).not.toHaveBeenCalled();
});
it('rejects a post without the recap code before talking to Discord', async () => {
  const mock = setup().mockResolvedValueOnce(
    Response.json({ url, html: '<p>Malformed Machine simulated</p>' }),
  );
  expect((await send(publish)).ok).toBe(false);
  expect(mock).toHaveBeenCalledTimes(1);
});
it('posts one clean link without mentions to the pinned channel and blocks repeats', async () => {
  const mock = setup();
  expect(await (await send({ ...publish, url: url + '?s=20' })).json()).toEqual(
    { sent: true },
  );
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
        url,
        html: '<p>Malformed Machine Simulated UGLY-AB1234567890</p>',
      }),
    )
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
