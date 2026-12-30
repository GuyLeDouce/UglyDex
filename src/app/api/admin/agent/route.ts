import { createRemoteJWKSet, jwtVerify } from 'jose';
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
  draftFields,
  profileFields,
  checkCost,
  expires,
  liveStates,
} from '@/domain/agent';
import { checkSigned, seal } from '@/server/agent-guard';
import { sepoliaClient, inspectDrop, RuleError } from '@/server/agent-chain';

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
    address: walletField,
    draft: draftFields,
  }),
  z.strictObject({
    action: z.literal('arm'),
    address: walletField,
    plan: planFields,
    raw: z
      .string()
      .max(1800)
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
  if (!profile || input.action === 'arm') {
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
  const defaults = {
    name: 'Agent Ugly',
    enabled: false,
    token: null,
    ceiling: '0.005',
  };
  if (input.action === 'read') {
    const [tokens, activity] = await Promise.all([
      owned(collector),
      db().agentJob.findMany({
        where: { address, actor },
        select: {
          id: true,
          plan: true,
          txHash: true,
          status: true,
          note: true,
          attempts: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);
    const { name, token, enabled, ceiling } = profile ?? defaults;
    return reply({
      tokens,
      activity,
      draft: profile?.draft ?? null,
      profile: {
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
  if (input.action === 'preview' || input.action === 'arm') {
    const plan = input.action === 'arm' ? input.plan : input.draft;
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
    const info = await inspectDrop(sepoliaClient(), input.address, plan);
    if (input.action === 'preview') return reply(info);
    if (input.plan.nonce !== info.nonce)
      return fail('Nonce changed. Review again.');
  }
  const txHash =
    input.action === 'arm'
      ? await checkSigned(input.plan, input.address, input.raw as Hex)
      : null;
  return db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${address}, 2873))`;
    const current = await tx.agentProfile.findUnique({ where: { address } });
    if (current && current.actor !== actor) return fail('Wrong account', 403);
    const active = await tx.agentJob.findFirst({
      where: { address, status: { in: liveStates } },
    });
    if (input.action === 'cancel') {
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
      !txHash ||
      !current?.enabled ||
      active ||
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
        nextCheck: starts,
        status: 'armed',
        note: 'Waiting for the signed window',
        sealed: seal(input.raw as Hex, plan.id),
        txHash,
      },
    });
    await tx.agentProfile.update({
      where: { address },
      data: {
        draft: draftFields.parse(
          Object.fromEntries(
            Object.entries(plan).filter(([k]) => k !== 'id' && k !== 'nonce'),
          ),
        ),
      },
    });
    return reply({ ok: true });
  });
}
export async function POST(req: Request) {
  try {
    return await run(req);
  } catch (e) {
    return e instanceof RuleError
      ? fail(e.message)
      : fail(
          'Could not verify the request. Refresh your agent before retrying.',
          409,
        );
  }
}
