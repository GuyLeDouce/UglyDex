import 'server-only';
import { sendNotice } from './agent-channel';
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
        let alertNote;
        try {
          const sent = await sendNotice(
            id,
            j.status.toUpperCase() +
              ' · Mission start <t:' +
              Math.floor(j.starts.getTime() / 1000) +
              ':f>',
          );
          alertNote = 'Delivered · ' + j.status + ' · ' + sent.link;
        } catch {
          alertNote =
            'Channel alert unconfirmed · check privacy and Ugly Bot permissions.';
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
