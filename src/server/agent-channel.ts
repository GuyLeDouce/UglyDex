import 'server-only';
import { z } from 'zod';

const id = z.string().regex(/^\d{17,20}$/);
const bits = z
  .string()
  .regex(/^\d+$/)
  .transform((v) => BigInt(v));
const channel = z.object({
  id,
  guild_id: id,
  type: z.literal(0),
  name: z.string(),
  permission_overwrites: z.array(
    z.object({
      id,
      type: z.union([z.literal(0), z.literal(1)]),
      allow: bits,
      deny: bits,
    }),
  ),
});
const roles = z.array(
  z.object({
    id,
    name: z.string().optional(),
    permissions: bits,
    tags: z.object({ bot_id: id.optional() }).optional(),
  }),
);
const VIEW = 1024n,
  ADMIN = 8n;
export const destination = '1587711178325491762';
export function privateChannel(
  raw: unknown,
  rawRoles: unknown,
  guild: string,
  owner: string,
  bot: string,
  members = new Map<string, { admin: boolean; username: string }>(),
) {
  const ch = channel.parse(raw);
  const group = roles.parse(rawRoles);
  if (ch.id !== destination || ch.guild_id !== guild)
    throw Error('Wrong server or destination.');
  const everyone = ch.permission_overwrites.find(
    (x) => x.type === 0 && x.id === guild,
  );
  if (!everyone || !(everyone.deny & VIEW) || everyone.allow & VIEW)
    throw Error('Channel must deny View Channel to @everyone.');
  const viewers: string[] = [];
  for (const rule of ch.permission_overwrites) {
    if (!(rule.allow & VIEW)) continue;
    if (rule.type === 1) {
      const member = members.get(rule.id);
      if (rule.id !== owner && rule.id !== bot && !member?.admin)
        viewers.push(
          'member ' + rule.id + (member ? ' (@' + member.username + ')' : ''),
        );
    } else {
      const r = group.find((v) => v.id === rule.id);
      if (!r || (!(r.permissions & ADMIN) && r.tags?.bot_id !== bot))
        viewers.push(
          'role ' + (r?.name ? r.name + ' (' + rule.id + ')' : rule.id),
        );
    }
  }
  if (viewers.length)
    throw Error(
      'Channel privacy check failed. Remove the explicit View Channel allow for ' +
        viewers.join(', ') +
        '. Connected bot member ID ' +
        bot +
        '.',
    );
  return ch.name;
}
async function discord(path: string, body?: object) {
  const token = process.env.AGENT_DISCORD_BOT_TOKEN?.trim();
  if (!token) throw Error('Missing Ugly Bot reference.');
  const res = await fetch('https://discord.com/api/v10/' + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: 'Bot ' + token,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw Error('Discord ' + res.status + ' · check Ugly Bot channel access.');
  return res.json();
}
export async function sendNotice(owner: string, message: string) {
  const guild = id.parse(process.env.AGENT_DISCORD_GUILD_ID);
  const [ch, group, me] = await Promise.all([
    discord('channels/' + destination),
    discord('guilds/' + guild + '/roles'),
    discord('users/@me'),
  ]);
  const bot = id.parse(me.id);
  if (!me.bot) throw Error('Bot identity unavailable.');
  const target = channel.parse(ch);
  if (target.guild_id !== guild || target.id !== destination)
    throw Error('Wrong server or destination.');
  const admins = new Set(
    roles
      .parse(group)
      .filter((r) => r.permissions & ADMIN)
      .map((r) => r.id),
  );
  const members = new Map<string, { admin: boolean; username: string }>();
  const extra = target.permission_overwrites.filter(
    (r) => r.type === 1 && r.allow & VIEW && r.id !== bot && r.id !== owner,
  );
  // Bound Discord requests. Any unresolved member still blocks delivery.
  for (const rule of extra.slice(0, 5)) {
    try {
      const m = z
        .object({
          user: z.object({ id, username: z.string() }),
          roles: z.array(id),
        })
        .parse(await discord('guilds/' + guild + '/members/' + rule.id));
      if (m.user.id === rule.id)
        members.set(rule.id, {
          admin: m.roles.some((r) => admins.has(r)),
          username: m.user.username,
        });
    } catch {
      break;
    }
  }
  const name = privateChannel(ch, group, guild, owner, bot, members);
  const receipt = await discord('channels/' + destination + '/messages', {
    allowed_mentions: { parse: [] },
    content:
      '**Ugly Agent · Sepolia**\n' +
      message +
      '\n<https://uglydex.com/admin/agent>',
  });
  if (
    receipt.channel_id !== destination ||
    receipt.author?.id !== bot ||
    !id.safeParse(receipt.id).success
  )
    throw Error('Discord receipt unavailable.');
  return {
    name,
    link:
      'https://discord.com/channels/' +
      guild +
      '/' +
      destination +
      '/' +
      receipt.id,
  };
}
