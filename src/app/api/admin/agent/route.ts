import { createRemoteJWKSet, jwtVerify } from 'jose';
import { feeMarket } from '@/server/agent-market';
import { outlook } from '@/domain/beast';
import { z } from 'zod';
import { type Hex } from 'viem';
import { adminActor } from '@/server/admin';
import { authHash, rateLimit, requireOrigin } from '@/server/auth';
import { db } from '@/server/db';
import { jsonBody } from '@/server/http';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import {
  walletField,
  planFields,
  alternative,
  draftFields,
  profileFields,
  checkCost,
  expires,
  liveStates,
  nextOrder,
  asDraft,
  type Draft,
} from '@/domain/agent';
import { binding, checkSigned, seal } from '@/server/agent-guard';
import { settling } from '@/domain/agent72';
import { sepoliaClient, inspectDrop, RuleError } from '@/server/agent-chain';

import { replacePending } from '@/server/agent-replace';
import { recordFor } from '@/server/agent-record';
import { checkpoint, modes } from '@/domain/mission';
import {
  benchmarkHash,
  scout,
  rehearse,
  validateTerms,
} from '@/server/agent-scout';
import { sendNotice } from '@/server/agent-channel';
import { notificationOwner } from '@/server/agent-notices';
const app = process.env.PRIVY_APP_ID?.trim();
const keys = app
  ? createRemoteJWKSet(
      new URL(
        'https://api.privy.io/v1/apps/' +
          encodeURIComponent(app) +
          '/jwks.json',
      ),
    )
  : null;
const schema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('market'),
    address: walletField,
  }),
  z.strictObject({
    action: z.literal('replace'),
    tier: z.union([z.literal(25), z.literal(50), z.literal(100)]),
    address: walletField,
    id: z.uuid(),
    raw: z
      .string()
      .max(4096)
      .regex(/^0x[0-9a-f]+$/),
  }),
  z.strictObject({
    action: z.literal('scan'),
    address: walletField,
    contract: walletField,
  }),
  z.strictObject({
    action: z.literal('alerts'),
    address: walletField,
    enabled: z.boolean(),
  }),
  z.strictObject({ action: z.literal('read'), address: walletField }),
  z.strictObject({
    action: z.literal('save'),
    address: walletField,
    profile: profileFields,
  }),
  z.strictObject({ action: z.literal('stop'), address: walletField }),
  z.strictObject({
    action: z.literal('cancel'),
    address: walletField,
    id: z.uuid(),
  }),
  z.strictObject({
    action: z.literal('draft'),
    address: walletField,
    draft: draftFields,
  }),
  z.strictObject({
    action: z.literal('preview'),
    strategy: z.enum(modes).optional(),
    adaptive: z.boolean().optional(),
    address: walletField,
    draft: draftFields,
  }),
  z.strictObject({
    action: z.literal('arm'),
    draftCeiling: draftFields.shape.fee.optional(),
    strategy: z.enum(modes).optional(),
    address: walletField,
    plan: planFields,
    fallbackRaw: z
      .string()
      .max(4096)
      .regex(/^0x[0-9a-f]+$/)
      .optional(),
    raw: z
      .string()
      .max(4096)
      .regex(/^0x[0-9a-f]+$/),
  }),
]);
const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
const fail = (error: string, status = 400) => reply({ error }, status);
async function owned(collectorId: string) {
  const wallets = await db().collectorWallet.findMany({
    where: { collectorId, chainId: 1, status: 'ACTIVE', revokedAt: null },
    select: { walletAddress: true },
  });
  return (
    await db().squig.findMany({
      where: {
        chainId: 1,
        contractAddress: SQUIGS_CONTRACT,
        ownerships: {
          some: {
            isCurrent: true,
            walletAddress: { in: wallets.map((w) => w.walletAddress) },
          },
        },
      },
      select: { tokenId: true },
      orderBy: { tokenId: 'asc' },
    })
  ).map((s) => s.tokenId);
}
function slot(
  rows: { plan: unknown; status: string }[],
  draft: Draft,
  info: Awaited<ReturnType<typeof inspectDrop>>,
) {
  if (rows.some((r) => r.status !== 'armed')) throw new RuleError(settling);
  const plans = rows.map((r) => planFields.parse(r.plan));
  if (
    info.remaining !== null &&
    plans
      .filter((p) => p.contract === draft.contract)
      .reduce(
        (n, p) => n + p.quantity,
        draft.quantity + (draft.supplyBuffer ?? 0),
      ) > info.remaining
  )
    throw new RuleError('Queue exceeds remaining supply.');
  try {
    return nextOrder(plans, draft, info.nonce, info.balance);
  } catch (e) {
    throw new RuleError((e as Error).message);
  }
}
const selection = {
  id: true,
  plan: true,
  txHash: true,
  status: true,
  note: true,
  attempts: true,
  releasedAt: true,
  timing: true,
  deliveries: true,
  updatedAt: true,
  watch: true,
  checkpoint: true,
  strategy: true,
  gasWei: true,
  priorHash: true,
};
async function run(req: Request) {
  const owner = await adminActor();
  if (!owner?.startsWith('collector:')) return fail('Unavailable', 404);
  try {
    requireOrigin(req);
  } catch {
    return fail('Invalid origin', 403);
  }
  if (!keys || !app) return fail('Privy unavailable', 503);
  await rateLimit('agent', owner, 90);
  const parsed = schema.safeParse(await jsonBody(req));
  if (!parsed.success)
    return fail('Check the contract, date, price, quantity and limits.');
  const input = parsed.data;
  const address = input.address.toLowerCase();
  const collector = owner.slice(10);
  const { payload } = await jwtVerify(
    (req.headers.get('authorization') || '').replace(/^Bearer /, ''),
    keys,
    {
      algorithms: ['ES256'],
      issuer: 'privy.io',
      audience: app,
      requiredClaims: ['exp', 'sub', 'sid'],
    },
  );
  const uid = payload.sub;
  if (!uid || !/^did:privy:[a-zA-Z0-9_-]+$/.test(uid))
    return fail('Unlock Privy again.', 403);
  const actor = authHash('agent-owner:' + uid);
  const profile = await db().agentProfile.findUnique({ where: { address } });
  if (profile && profile.actor !== actor)
    return fail('Use the original Privy account.', 403);
  if (!profile || input.action === 'arm' || input.action === 'replace') {
    const secret = process.env.PRIVY_APP_SECRET?.trim();
    if (!secret) return fail('Privy unavailable', 503);
    const result = await fetch(
      'https://api.privy.io/v1/users/' + encodeURIComponent(uid),
      {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization:
            'Basic ' + Buffer.from(app + ':' + secret).toString('base64'),
          'privy-app-id': app,
        },
      },
    );
    if (!result.ok) return fail('Unable to verify this Privy wallet.', 503);
    const user = await result.json();
    if (
      user.id !== uid ||
      !user.linked_accounts?.some(
        (w: {
          address?: string;
          wallet_client_type?: string;
          type: string;
          chain_type?: string;
        }) =>
          w.type === 'wallet' &&
          w.wallet_client_type === 'privy' &&
          w.chain_type === 'ethereum' &&
          w.address?.toLowerCase() === address,
      )
    )
      return fail('Select your own embedded wallet.', 403);
  }
  if (input.action === 'market') return reply({ market: await feeMarket() });
  if (input.action === 'replace')
    return reply(
      await replacePending(
        actor,
        input.address,
        input.id,
        input.raw as Hex,
        input.tier,
      ),
    );
  const defaults = {
    name: 'Agent Ugly',
    enabled: false,
    token: null,
    ceiling: '0.005',
  };
  if (input.action === 'scan') {
    const c = sepoliaClient();
    const [scan, history] = await Promise.all([
      scout(c, input.address, input.contract),
      c
        .getFeeHistory({
          blockCount: 24,
          blockTag: 'latest',
          rewardPercentiles: [75],
        })
        .catch(() => null),
    ]);
    if (history) {
      const tips = (history.reward ?? [])
        .map((r) => r[0] ?? 0n)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const tip = tips[Math.floor(tips.length / 2)] ?? 100000n;
      scan.outlook = outlook(
        history.baseFeePerGas.slice(0, -1),
        tip > 1000000n ? 1000000n : tip,
      );
    }
    return reply(scan);
  }
  if (input.action === 'alerts') {
    const recipient = input.enabled ? await notificationOwner() : null;
    if (input.enabled && !recipient)
      return fail('Discord owner sign-in and bot setup required.', 403);
    if (!profile) return fail('Save your agent first.');
    if (recipient && profile.alertDiscord === recipient)
      return reply({ ok: true });
    let confirmation: string | null = null;
    if (recipient) {
      try {
        const sent = await sendNotice(
          recipient,
          'Mission Control connected. Private test alerts are enabled for this channel.',
        );
        confirmation = 'Test delivered · ' + sent.link;
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        return fail(
          /^(Channel |Discord |Wrong server)/.test(msg)
            ? msg
            : 'Cannot verify the private channel. Check the bot and server settings.',
          409,
        );
      }
    }
    const changes = {
      alertCollector: recipient ? collector : null,
      alertDiscord: recipient,
      alertSince: recipient ? new Date() : null,
      alertNote: confirmation,
    };

    await db().agentProfile.updateMany({
      where: { address, actor },
      data: changes,
    });
    return reply({ ok: true });
  }
  if (input.action === 'read') {
    const [tokens, rows] = await Promise.all([
      owned(collector),
      db().$transaction(
        async (tx) => {
          const current = await tx.agentJob.findMany({
            where: { address, actor, status: { in: liveStates } },
            select: selection,
            orderBy: { starts: 'asc' },
          });
          const history = await tx.agentJob.findMany({
            where: { address, actor, status: { notIn: liveStates } },
            select: selection,
            orderBy: { createdAt: 'desc' },
            take: 50,
          });
          return [
            ...current,
            ...history.filter((j) => !current.some((r) => r.id === j.id)),
          ];
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    ]);
    const recipient = await notificationOwner(),
      canSee = !!recipient && profile?.alertDiscord === recipient;
    const activity = rows.map((row) => ({
      ...row,
      timing:
        row.timing && typeof row.timing === 'object' && 'checks' in row.timing
          ? row.timing
          : null,
      deliveries: canSee ? row.deliveries : [],
    }));
    const { name, token, enabled, ceiling } = profile ?? defaults;
    return reply({
      tokens,
      activity,
      record: await recordFor(address, actor),
      trial: (
        (await db().$queryRaw`
WITH trial AS (
 SELECT starts,status,watch,note,attempts,deliveries,timing,plan, extract(epoch FROM ("releasedAt"-starts))*1000 AS ms
 FROM "AgentJob" WHERE address=${address} AND actor=${actor}
 AND plan->>'codeHash'=${benchmarkHash} AND timing->>'version'='8.1'
 AND strategy='Ugly Rush' AND status NOT IN ('armed','broadcasting','pending','cancelled')
 ), safety AS (SELECT * FROM trial ORDER BY starts DESC LIMIT 20),
 speed AS (SELECT ms FROM safety WHERE ms IS NOT NULL)
 SELECT count(*)::int AS count,
 (count(*) FILTER (WHERE attempts=0 AND ms IS NULL AND status IN ('blocked','expired')))::int AS prevented,
 (count(*) FILTER (WHERE note LIKE 'Earlier order did not submit%'))::int AS dependent,
 (SELECT count(*)::int FROM speed) AS samples,
 (SELECT round(avg(ms),1) FROM speed)::float8 AS mean,
 (count(*) FILTER (WHERE ms IS NOT NULL AND timing->>'usedFallback'='true'))::int AS fallbacks,
 coalesce(sum((plan->>'quantity')::int) FILTER (WHERE status='minted'),0)::int AS tokens,
 (count(*) FILTER (WHERE attempts>1))::int AS retries,
 (avg((timing->'race'->>'inclusion')::float8) FILTER (WHERE status='minted')) AS inclusion,
 (count(timing->'race'->>'inclusion') FILTER (WHERE status='minted'))::int AS measured,
 (count(*) FILTER (WHERE status='minted'))::int AS confirmed,
 (count(*) FILTER (WHERE watch LIKE 'Simulation passed%'))::int AS preflight,
 (SELECT count(*)::int FROM speed WHERE ms>=75) AS outliers,
 (count(*) FILTER (WHERE deliveries @> '[{"event":"armed","status":"delivered"},{"event":"minted","status":"delivered"}]'::jsonb))::int AS notified,
 (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) FROM speed)::float8 AS median,
 (SELECT percentile_disc(0.95) WITHIN GROUP (ORDER BY ms) FROM speed)::int AS p95 FROM safety
`) as Record<string, unknown>[]
      ).map((row) => ({ ...row, notified: canSee ? row.notified : null }))[0],
      benchmark: (
        (await db().$queryRaw`
WITH recent AS (
 SELECT status, "priorHash",extract(epoch FROM ("releasedAt"-starts))*1000 AS ms
 FROM "AgentJob" WHERE address=${address} AND actor=${actor}
 AND plan->>'codeHash'=${benchmarkHash} AND status NOT IN ('armed','broadcasting','pending','cancelled')
 ORDER BY starts DESC LIMIT 50
)
SELECT count(*)::int AS count,count(ms)::int AS samples,
 (count(*) FILTER (WHERE status='minted'))::int AS confirmed,
 (count(*) FILTER (WHERE ms<50))::int AS "under50",
 count("priorHash")::int AS replacements,
 (percentile_cont(0.5) WITHIN GROUP (ORDER BY ms))::float8 AS median,
 (percentile_disc(0.95) WITHIN GROUP (ORDER BY ms))::int AS p95 FROM recent
`) as unknown[]
      )[0],
      draft: profile?.draft ?? null,
      alerts: {
        available: !!recipient,
        enabled: !!profile?.alertDiscord,
        last: canSee ? (profile?.alertNote ?? null) : null,
      },
      profile: {
        patch: profile?.patch ?? 'Radar',
        name,
        token: token && tokens.includes(token) ? token : null,
        enabled,
        ceiling,
      },
    });
  }
  if (
    input.action === 'save' &&
    input.profile.token &&
    !(await owned(collector)).includes(input.profile.token)
  )
    return fail('Pick a Squig in your current collection.');
  let verified: Awaited<ReturnType<typeof inspectDrop>> | undefined;
  if (input.action === 'preview' || input.action === 'arm') {
    const plan = input.action === 'arm' ? input.plan : input.draft;
    if (
      input.action === 'arm' &&
      input.strategy === 'Ugly Rush' &&
      (input.plan.fee !== input.draftCeiling || input.plan.maxBump)
    )
      return fail(
        'Ugly Rush needs a new full-ceiling quote with speed-up off. Refresh and simulate again.',
      );
    if (!profile?.enabled) return fail('Enable the agent first.');
    try {
      checkCost(plan, profile.ceiling);
    } catch (e) {
      return fail((e as Error).message);
    }
    if (
      plan.starts * 1000 < Date.now() + 5000 ||
      plan.starts * 1000 > Date.now() + 30 * 86400000
    )
      return fail('Pick a future start within 30 days. Leave time to sign.');
    const client = sepoliaClient();
    const [info, scan] = await Promise.all([
      inspectDrop(client, input.address, plan),
      scout(client, input.address, plan.contract),
    ]);
    validateTerms(scan, plan);
    verified =
      scan.remaining === undefined
        ? info
        : { ...info, remaining: scan.remaining };
    if (input.action === 'preview') {
      const rows = await db().agentJob.findMany({
        where: { address, status: { in: liveStates } },
        orderBy: { starts: 'asc' },
      });
      const nonce = slot(rows, plan, verified);
      const result = await rehearse(
        sepoliaClient(),
        input.address,
        plan,
        nonce,
        verified.codeHash as Hex,
        !!input.adaptive,
        input.strategy,
      );
      const smaller = alternative(result.plan);
      if (smaller)
        await rehearse(
          client,
          input.address,
          smaller,
          nonce,
          verified.codeHash as Hex,
          false,
          undefined,
          smaller,
        );
      return reply({
        ...result,
        baseNonce: verified.nonce,
        remaining: verified.remaining,
      });
    }
  }
  let extra = '';
  if (input.action === 'arm') {
    const smaller = alternative(input.plan);
    if (!!smaller !== !!input.fallbackRaw)
      return fail('Fallback signature mismatch.');
    if (smaller && input.fallbackRaw) {
      await checkSigned(smaller, input.address, input.fallbackRaw as Hex);
      extra = '.' + seal(input.fallbackRaw as Hex, binding(smaller));
    }
  }
  const txHash =
    input.action === 'arm'
      ? await checkSigned(input.plan, input.address, input.raw as Hex)
      : null;
  return db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${address}, 2873))`;
    const current = await tx.agentProfile.findUnique({ where: { address } });
    if (current && current.actor !== actor) return fail('Wrong account', 403);
    const queue = await tx.agentJob.findMany({
      orderBy: { starts: 'asc' },
      where: { address, status: { in: liveStates } },
    });
    const active = queue[0];
    if (input.action === 'cancel') {
      const selected = queue.find((r) => r.id === input.id);
      if (!selected || selected.status !== 'armed')
        return fail('Already released or closed.', 409);
      if (queue.at(-1)?.id !== input.id)
        return fail('Cancel later orders first to avoid a nonce gap.', 409);
      const updated = await tx.agentJob.updateMany({
        where: { address, actor, id: input.id, status: 'armed' },
        data: {
          status: 'cancelled',
          note: 'Cancelled before submission',
          sealed: null,
        },
      });
      return updated.count
        ? reply({ ok: true })
        : fail('Already submitted or closed. Check history.', 409);
    }
    if (input.action === 'stop' || input.action === 'save') {
      const next = input.action === 'save' ? input.profile : { enabled: false };
      if (
        next.enabled &&
        active &&
        input.action === 'save' &&
        input.profile.ceiling !== current?.ceiling
      )
        return fail('Cancel the active order before changing the ceiling.');
      await tx.agentProfile.upsert({
        where: { address },
        create: { actor, address, ...defaults, ...next },
        update: next,
      });
      if (!next.enabled) {
        await tx.agentJob.updateMany({
          where: { address, status: 'armed' },
          data: {
            status: 'cancelled',
            note: 'Stopped before dispatch',
            sealed: null,
          },
        });
        await tx.agentJob.updateMany({
          where: { address, status: 'broadcasting' },
          data: {
            status: 'pending',
            note: 'Stopped retries. Checking the original hash.',
            sealed: null,
          },
        });
      }
      return reply({ ok: true });
    }
    if (input.action === 'draft') {
      await tx.agentProfile.upsert({
        where: { address },
        create: { actor, address, ...defaults, draft: input.draft },
        update: { draft: input.draft },
      });
      return reply({ ok: true });
    }
    if (
      input.action !== 'arm' ||
      input.plan.gasCeiling !== input.draftCeiling ||
      !txHash ||
      !current?.enabled ||
      !verified ||
      input.plan.nonce !== slot(queue, input.plan, verified) ||
      current.ceiling !== profile?.ceiling ||
      input.plan.starts * 1000 <= Date.now()
    )
      return fail('Order changed or already active. Refresh and review.', 409);
    const plan = input.plan,
      starts = new Date(plan.starts * 1000);
    await tx.agentJob.create({
      data: {
        actor,
        address,
        id: plan.id,
        plan,
        starts,
        expires: new Date(expires(plan) * 1000),
        checkpoint: checkpoint(starts.getTime()),
        strategy: input.strategy ?? 'Manual',
        nextCheck: new Date(starts.getTime() - 5000),
        status: 'armed',
        note: 'Waiting for the signed window',
        timing: { version: '8.1' },
        sealed: seal(input.raw as Hex, binding(plan)) + extra,
        txHash,
      },
    });
    await tx.agentProfile.update({
      where: { address },
      data: {
        draft: asDraft(plan, input.draftCeiling),
      },
    });
    return reply({ ok: true });
  });
}
export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'P2002')
      return fail(
        'This transaction or nonce has already been reserved. Refresh and review a new order.',
        409,
      );
    return e instanceof RuleError
      ? fail(e.message)
      : fail(
          'Could not verify the request. Refresh your agent before retrying.',
          409,
        );
  }
}
