import { randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { isAddress, verifyMessage } from 'viem';
import { adminActor } from '@/server/admin';
import {
  currentSession,
  authHash,
  requireOrigin,
  rateLimit,
} from '@/server/auth';
import { db } from '@/server/db';

const kind = 'UGLY_WALLET_CREATE';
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
function fail(status: number) {
  return new Response(null, { status });
}
export async function POST(req: Request) {
  const actor = await adminActor();
  if (!actor?.startsWith('collector:')) return fail(404);
  const session = await currentSession();
  if (!session || actor !== 'collector:' + session.collectorId)
    return fail(404);
  try {
    requireOrigin(req);
  } catch {
    return fail(403);
  }
  const secret = process.env.PRIVY_APP_SECRET?.trim();
  if (!app || !keys || !secret) return fail(503);
  try {
    await rateLimit(kind, actor, 12);
    const { address, action, id, signature } = await req.json();
    if (typeof address !== 'string' || !isAddress(address)) return fail(400);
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
    if (!uid || !/^did:privy:[a-zA-Z0-9_-]+$/.test(uid)) return fail(403);
    const collectorId = session.collectorId;
    const signer = address.toLowerCase();
    const linked = await db().collectorWallet.findFirst({
      where: {
        collectorId,
        walletAddress: signer,
        chainId: 1,
        status: 'ACTIVE',
        revokedAt: null,
      },
      select: { id: true },
    });
    if (!linked) return fail(403);
    const subject = authHash(
      JSON.stringify([
        kind,
        app,
        uid,
        session.tokenHash,
        signer,
        req.headers.get('origin'),
      ]),
    );
    if (action === 'challenge') {
      const nonce = randomUUID();
      const expiresAt = new Date(Date.now() + 180000);
      const message = [
        req.headers.get('origin'),
        'I approve creating ONE new Ethereum wallet for my UglyDex owner account.',
        'This does not authorize any transfers, spending or automated minting.',
        'Signing wallet: ' + signer,
        'Privy user: ' + uid,
        'App: ' + app,
        'Expires: ' + expiresAt.toISOString(),
        'Nonce: ' + nonce,
      ].join('\n');
      await db().authChallenge.create({
        data: { id: nonce, kind, subject, message, collectorId, expiresAt },
      });
      return Response.json(
        { id: nonce, message },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (
      action !== 'create' ||
      typeof id !== 'string' ||
      typeof signature !== 'string' ||
      !/^0x[\da-f]{130}$/i.test(signature)
    )
      return fail(400);
    const scope = { id, kind, subject, collectorId, consumedAt: null };
    const challenge = await db().authChallenge.findFirst({
      where: { ...scope, expiresAt: { gt: new Date() } },
    });
    if (
      !challenge?.message ||
      !(await verifyMessage({
        address,
        message: challenge.message,
        signature: signature as `0x${string}`,
      }))
    )
      return fail(403);
    const used = await db().authChallenge.updateMany({
      where: { ...scope, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    if (used.count !== 1) return fail(409);
    const result = await fetch(
      'https://api.privy.io/v1/users/' + encodeURIComponent(uid) + '/wallets',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization:
            'Basic ' + Buffer.from(app + ':' + secret).toString('base64'),
          'privy-app-id': app,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ wallets: [{ chain_type: 'ethereum' }] }),
      },
    );
    return result.ok ? Response.json({ created: true }) : fail(502);
  } catch {
    return fail(403);
  }
}
