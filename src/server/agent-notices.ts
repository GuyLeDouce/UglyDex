import 'server-only';
import { db } from './db';
import { currentSession, authHash } from './auth';
import { configuredAdminOwner } from '@/domain/admin-profiles';
import { readEnv } from './env';
const token = process.env.AGENT_DISCORD_BOT_TOKEN?.trim();
function owner() {
  const env = readEnv();
  return configuredAdminOwner(
    env.ADMIN_OWNER_DISCORD_ID,
    env.ADMIN_DISCORD_IDS,
  );
}
export async function notificationOwner() {
  if (!token) return null;
  const session = await currentSession(),
    id = owner();
  return id &&
    session?.authMethod === 'DISCORD_OAUTH' &&
    session.credentialFingerprint === authHash('DISCORD_OAUTH:' + id)
    ? id
    : null;
}
async function post(path: string, body: object) {
  const res = await fetch('https://discord.com/api/v10/' + path, {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
    headers: {
      Authorization: 'Bot ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error('Discord unavailable');
  return res.json();
}
let running = false;
export async function missionNotices() {
  if (!token || running) return;
  running = true;
  try {
    const id = owner();
    if (!id) return;
    const profiles = await db().agentProfile.findMany({
      where: { alertDiscord: id, alertSince: { not: null } },
    });
    for (const p of profiles) {
      if (!p.alertSince || !p.alertCollector) continue;
      const verified = await db().externalIdentity.findFirst({
        where: {
          collectorId: p.alertCollector,
          provider: 'DISCORD',
          externalId: id,
          authenticatedAt: { not: null },
        },
      });
      if (!verified) continue;
      const jobs = await db().agentJob.findMany({
        where: {
          actor: p.actor,
          address: p.address,
          updatedAt: {
            gte: new Date(
              Math.max(p.alertSince.getTime(), Date.now() - 86400000),
            ),
          },
          status: { notIn: ['pending', 'broadcasting'] },
        },
        orderBy: { updatedAt: 'desc' },
        take: 20,
        select: { id: true, noticeState: true, status: true, starts: true },
      });
      for (const j of jobs) {
        if (j.noticeState === j.status) continue;
        // Claim without changing the worker's optimistic updatedAt lock.
        const count = await db()
          .$executeRaw`UPDATE "AgentJob" SET "noticeState"=${j.status} WHERE "id"=${j.id} AND "status"=${j.status} AND "noticeState" IS DISTINCT FROM ${j.status} AND EXISTS (SELECT 1 FROM "AgentProfile" WHERE "address"=${p.address} AND "alertDiscord"=${id} AND "alertSince"=${p.alertSince})`;
        if (!count) continue;
        let alertNote = 'DM sent · ' + j.status;
        try {
          const channel = await post('users/@me/channels', {
            recipient_id: id,
          });
          if (!/^\d{17,20}$/.test(channel.id)) throw Error();
          await post('channels/' + channel.id + '/messages', {
            allowed_mentions: { parse: [] },
            content:
              'Ugly Agent · Sepolia · ' +
              j.status.toUpperCase() +
              '\nMission start <t:' +
              Math.floor(j.starts.getTime() / 1000) +
              ':f>\nhttps://uglydex.com/admin/agent',
          });
        } catch {
          alertNote = 'DM failed · check Discord privacy and bot settings';
        }
        await db().agentProfile.updateMany({
          where: { address: p.address, alertDiscord: id },
          data: { alertNote },
        });
      }
    }
  } finally {
    running = false;
  }
}
