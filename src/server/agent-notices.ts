import 'server-only';
import { advice } from '@/domain/beast';
import { formatEther } from 'viem';
import { planFields, isProof } from '@/domain/agent';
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
        select: {
          plan: true,
          watch: true,
          note: true,
          gasWei: true,
          strategy: true,
          releasedAt: true,
          id: true,
          noticeState: true,
          updatedAt: true,
          status: true,
          starts: true,
        },
      });
      for (const j of jobs) {
        const warning =
          j.status === 'armed'
            ? /Gas above|Simulation or network/.test(j.note)
              ? j.note
              : j.watch &&
                  /gas above|gas near|low supply|payment|insufficient|failed|unavailable|exceeds/i.test(
                    j.watch,
                  )
                ? j.watch
                : null
            : null;
        const event = warning ? 'watch:' + warning : j.status;
        if (j.noticeState === event) continue;
        const key = crypto.randomUUID();
        const entry = JSON.stringify([
          { key, event, at: new Date().toISOString(), status: 'unconfirmed' },
        ]);
        // Claim without changing the worker's optimistic updatedAt lock.
        const count = await db()
          .$executeRaw`UPDATE "AgentJob" SET "noticeState"=${event}, "deliveries"="deliveries" || ${entry}::jsonb WHERE "id"=${j.id} AND "status"=${j.status} AND "noticeState" IS NOT DISTINCT FROM ${j.noticeState} AND "updatedAt"=${j.updatedAt}::timestamp AND EXISTS (SELECT 1 FROM "AgentProfile" WHERE "address"=${p.address} AND "alertDiscord"=${id} AND "alertSince"=${p.alertSince})`;
        if (!count) continue;
        let alertNote;
        let link: string | undefined;
        try {
          const plan = planFields.parse(j.plan);
          const title = warning
            ? '⚠ Watch alert · ' + warning
            : j.status === 'armed'
              ? '👁 ARMED · Eyes on the drop.'
              : j.status === 'minted'
                ? '🟢 MINTED · Another one secured.'
                : j.status.toUpperCase() + ' · ' + j.note;
          const sent = await sendNotice(
            id,
            [
              title,
              warning
                ? advice(warning)
                : j.noticeState?.startsWith('watch:') && j.status === 'armed'
                  ? 'Previous watch warning cleared. Continue monitoring.'
                  : '',
              (isProof(plan.method)
                ? 'WL'
                : plan.method === 'public'
                  ? 'Standard'
                  : 'Field test') +
                ' × ' +
                plan.quantity +
                ' · ' +
                plan.price +
                ' test ETH each · ' +
                (j.strategy ?? 'Manual'),
              'Mission start <t:' +
                Math.floor(j.starts.getTime() / 1000) +
                ':F>',
              j.releasedAt
                ? 'Released after ' +
                  (j.releasedAt.getTime() - j.starts.getTime()) +
                  ' ms'
                : '',
              j.gasWei
                ? 'Gas ' + formatEther(BigInt(j.gasWei)) + ' test ETH'
                : '',
            ]
              .filter(Boolean)
              .join('\n'),
          );
          link = sent.link;
          alertNote =
            'Delivered · ' +
            (warning ? 'warning · ' + warning : j.status) +
            ' · ' +
            sent.link;
        } catch {
          alertNote =
            'Channel alert unconfirmed · check privacy and Ugly Bot permissions.';
        }
        if (link) {
          const result = JSON.stringify({
            status: 'delivered',
            link,
            deliveredAt: new Date().toISOString(),
          });
          await db()
            .$executeRaw`UPDATE "AgentJob" SET "deliveries"=(SELECT jsonb_agg(CASE WHEN item->>'key'=${key} THEN item || ${result}::jsonb ELSE item END ORDER BY idx) FROM jsonb_array_elements("deliveries") WITH ORDINALITY AS t(item,idx)) WHERE id=${j.id}`;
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
