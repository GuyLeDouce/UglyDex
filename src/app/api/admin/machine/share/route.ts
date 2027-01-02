import { z } from 'zod';
import { adminActor } from '@/server/admin';
import { authHash, rateLimit, requireOrigin } from '@/server/auth';
import { jsonBody } from '@/server/http';
import { db } from '@/server/db';
import { machineChannel, postLink } from '@/domain/machine-share';

const round = {
  week: z.number().int().positive().max(1000000),
  profile: z.number().int().min(0).max(39),
};
const schema = z.discriminatedUnion('action', [
  z.strictObject({ ...round, action: z.literal('prepare') }),
  z.strictObject({
    ...round,
    action: z.literal('publish'),
    url: z.string().max(512),
    channel: z.literal(machineChannel),
  }),
]);
const pending = 'MACHINE_SHARE_PENDING',
  sent = 'MACHINE_SHARE_SENT';
const failure = (message: string, status = 400) =>
  Response.json({ error: message }, { status });

async function verify(
  post: NonNullable<ReturnType<typeof postLink>>,
  tag: string,
) {
  const params = new URLSearchParams({
    url: post.url,
    omit_script: 'true',
    hide_thread: 'true',
    hide_media: 'true',
  });
  const r = await fetch('https://publish.x.com/oembed?' + params, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return false;
  const data = await r.json();
  const link = typeof data.url === 'string' && postLink(data.url);
  if (
    !link ||
    link.url.toLowerCase() !== post.url.toLowerCase() ||
    typeof data.html !== 'string'
  )
    return false;
  // Never render remote HTML. Check only text in the public post.
  const text =
    data.html
      .match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]
      .replace(/<[^>]*>/g, '') ?? '';
  return (
    text.includes(tag) &&
    /Malformed Machine/i.test(text) &&
    /\bsimulated\b/i.test(text)
  );
}

export async function POST(request: Request) {
  try {
    requireOrigin(request);
  } catch {
    return failure('Invalid origin.', 403);
  }
  const actor = await adminActor();
  if (!actor) return failure('Admin sign-in required.', 403);
  const input = schema.safeParse(
    await jsonBody(request, 2048).catch(() => null),
  );
  if (!input.success) return failure('Check your post link.');
  const data = input.data;
  try {
    await rateLimit(
      'machine-share-' + data.action,
      actor,
      data.action === 'prepare' ? 30 : 5,
    );
  } catch {
    return failure('Please wait a minute and try again.', 429);
  }
  const scope = actor + ':' + data.profile + ':' + data.week;
  const tag =
    'UGLY-' +
    authHash('machine-share:' + scope)
      .slice(0, 12)
      .toUpperCase();
  if (data.action === 'prepare')
    return Response.json({ tag }, { headers: { 'Cache-Control': 'no-store' } });
  const post = postLink(data.url);
  if (!post) return failure('Paste a public X post link.');
  if (!(await verify(post, tag).catch(() => false)))
    return failure(
      'Could not verify your public post. Keep the code, Malformed Machine and Simulated in the post. New posts may take a minute.',
    );
  const token = process.env.AGENT_DISCORD_BOT_TOKEN?.trim();
  const guild = process.env.AGENT_DISCORD_GUILD_ID?.trim();
  if (!token || !guild) return failure('UglyBot is not configured.', 503);
  const endpoint = 'https://discord.com/api/v10/channels/' + machineChannel;
  const headers = {
    Authorization: 'Bot ' + token,
    'Content-Type': 'application/json',
  };
  const channel = await fetch(endpoint, {
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (
    channel?.id !== machineChannel ||
    channel.guild_id !== guild ||
    ![0, 5].includes(channel.type)
  )
    return failure('UglyBot could not confirm the Discord channel.', 503);
  // Serialize the short reservation only, never hold a transaction across a network call.
  const audit = await db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'machine-share'},0))`;
    const existing = await tx.operationalAudit.findFirst({
      where: {
        action: { in: [pending, sent] },
        OR: [{ actor: scope }, { subject: post.id }],
      },
    });
    if (existing) return null;
    return tx.operationalAudit.create({
      data: {
        actor: scope,
        action: pending,
        subject: post.id,
        detail: { channel: machineChannel },
      },
    });
  });
  if (!audit)
    return failure(
      'This post or weekly bonus has already been submitted.',
      409,
    );
  const response = await fetch(endpoint + '/messages', {
    method: 'POST',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      content: '🎰 Malformed Machine • Simulated weekly winnings\n' + post.url,
      allowed_mentions: { parse: [] },
      nonce: 'mm' + post.id,
      enforce_nonce: true,
    }),
  }).catch(() => null);
  if (response && response.status >= 400 && response.status < 500) {
    await db().operationalAudit.update({
      where: { id: audit.id },
      data: { action: 'MACHINE_SHARE_REJECTED' },
    });
    return failure(
      'Discord rejected the post. Check UglyBot permissions or retry later.',
      502,
    );
  }
  const message = response?.ok ? await response.json().catch(() => null) : null;
  if (message?.channel_id !== machineChannel || !message.id)
    return failure(
      'Delivery unconfirmed. This submission is locked to prevent duplicates. Check Discord. No spin issued.',
      502,
    );
  await db().operationalAudit.update({
    where: { id: audit.id },
    data: {
      action: sent,
      detail: { channel: machineChannel, message: message.id },
    },
  });
  return Response.json({ sent: true });
}
