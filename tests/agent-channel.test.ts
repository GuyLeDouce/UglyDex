import { it, expect, vi, afterEach } from 'vitest';
import {
  destination,
  privateChannel,
  sendNotice,
} from '@/server/agent-channel';
const guild = '111111111111111111',
  bot = '222222222222222222',
  owner = '333333333333333333',
  role = '444444444444444444';
const base = { id: destination, type: 0, guild_id: guild, name: 'missions' };
const deny = { id: guild, type: 0, allow: '0', deny: '1024' };
const grant = { id: role, type: 0, allow: '1024', deny: '0' };
const ch = { ...base, permission_overwrites: [deny, grant] };
const roles = [{ id: role, permissions: '8' }];
it('rejects public and non-admin access and wrong destinations', () => {
  for (const item of [
    { ...ch, id: role },
    { ...ch, guild_id: role },
    { ...ch, permission_overwrites: [] },
    { ...ch, permission_overwrites: [deny, { ...grant, type: 1 }] },
  ])
    expect(() => privateChannel(item, roles, guild, owner, bot)).toThrow();
  expect(() =>
    privateChannel(
      ch,
      [{ id: role, name: 'Testers', permissions: '0' }],
      guild,
      owner,
      bot,
    ),
  ).toThrow('Testers (' + role + ')');
  expect(privateChannel(ch, roles, guild, owner, bot)).toBe('missions');
});
it('distinguishes a bot member from another viewer and reports both IDs', () => {
  const member = { ...grant, type: 1 };
  const allowed = {
    ...ch,
    permission_overwrites: [deny, { ...member, id: bot }],
  };
  expect(privateChannel(allowed, roles, guild, owner, bot)).toBe('missions');
  expect(() =>
    privateChannel(
      {
        ...ch,
        permission_overwrites: [...allowed.permission_overwrites, member],
      },
      roles,
      guild,
      owner,
      bot,
    ),
  ).toThrow('member ' + role + '. Connected bot member ID ' + bot);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('rechecks permissions on every send and verifies the receipt', async () => {
  vi.stubEnv('AGENT_DISCORD_BOT_TOKEN', 'fake');
  vi.stubEnv('AGENT_DISCORD_GUILD_ID', guild);
  const request = vi.fn(async (url: string, opts: RequestInit) =>
    Response.json(
      opts.method === 'POST'
        ? { channel_id: destination, id: role, author: { id: bot } }
        : url.endsWith('roles')
          ? roles
          : url.endsWith('@me')
            ? { bot: true, id: bot }
            : ch,
    ),
  );
  vi.stubGlobal('fetch', request);
  expect((await sendNotice(owner, 'test')).link).toContain(destination);
  request.mockResolvedValueOnce(
    Response.json({ ...ch, permission_overwrites: [] }),
  );
  await expect(sendNotice(owner, 'test')).rejects.toThrow();
  expect(
    request.mock.calls.filter(([, o]) => o.method === 'POST'),
  ).toHaveLength(1);
});
it('checks individual administrator grants again before each delivery', async () => {
  vi.stubEnv('AGENT_DISCORD_BOT_TOKEN', 'fake');
  vi.stubEnv('AGENT_DISCORD_GUILD_ID', guild);
  const viewer = '555555555555555555';
  let member = { user: { id: viewer, username: 'tester' }, roles: [role] };
  let sent = 0;
  vi.stubGlobal('fetch', async (url: string, opts: RequestInit) => {
    if (opts.method === 'POST') {
      sent++;
      return Response.json({
        channel_id: destination,
        id: role,
        author: { id: bot },
      });
    }
    if (url.endsWith('/members/' + viewer)) return Response.json(member);
    return Response.json(
      url.endsWith('roles')
        ? roles
        : url.endsWith('@me')
          ? { bot: true, id: bot }
          : {
              ...ch,
              permission_overwrites: [deny, { ...grant, type: 1, id: viewer }],
            },
    );
  });
  await sendNotice(owner, 'test');
  member.roles = [];
  await expect(sendNotice(owner, 'test')).rejects.toThrow('@tester');
  member.roles = [role];
  member.user.id = owner;
  await expect(sendNotice(owner, 'test')).rejects.toThrow('member ' + viewer);
  expect(sent).toBe(1);
});
