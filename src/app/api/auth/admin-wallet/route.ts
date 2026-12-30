import { randomBytes } from 'node:crypto';
import { getAddress, verifyMessage, type Hex } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { z } from 'zod';
import { adminLoginCandidate } from '@/server/admin';
import { adminLoginStatement } from '@/server/admin-wallets';
import {
  authGuard,
  authHash,
  installSession,
  requestAuthOrigin,
  rateLimit,
} from '@/server/auth';
import { db } from '@/server/db';
import { jsonBody, authError } from '@/server/http';
import { normalizeWallet } from '@/domain/validation';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('challenge'), address: z.string().length(42) }),
  z.object({
    action: z.literal('verify'),
    address: z.string().length(42),
    nonce: z.string().regex(/^[a-f0-9]{64}$/),
    signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/),
  }),
]);
export async function POST(req: Request) {
  try {
    await authGuard(req);
    const data = schema.parse(await jsonBody(req));
    const address = normalizeWallet(data.address);
    const session = await adminLoginCandidate(address);
    if (!session) return new Response(null, { status: 404 });
    const { collectorId, tokenHash } = session;
    const origin = requestAuthOrigin(req);
    await rateLimit('admin-reauth', collectorId, 12);
    const nonce =
      data.action === 'challenge'
        ? randomBytes(32).toString('hex')
        : data.nonce;
    const scope = {
      id: authHash(JSON.stringify(['admin-reauth', tokenHash, origin, nonce])),
      subject: address,
      kind: 'admin-reauth',
      collectorId,
    };
    if (data.action === 'challenge') {
      const now = new Date(),
        expiresAt = new Date(now.getTime() + 300000);
      const message = createSiweMessage({
        address: getAddress(address),
        domain: new URL(origin).host,
        chainId: 1,
        uri: origin + '/admin/wallet',
        version: '1',
        nonce,
        issuedAt: now,
        expirationTime: expiresAt,
        statement: adminLoginStatement,
      });
      await db().authChallenge.create({
        data: { ...scope, message, expiresAt },
      });
      return Response.json(
        { nonce, message },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    const pending = {
      ...scope,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    };
    const challenge = await db().authChallenge.findFirst({ where: pending });
    if (
      !challenge?.message ||
      !(await verifyMessage({
        address,
        message: challenge.message,
        signature: data.signature as Hex,
      }))
    )
      throw Error('INVALID_SIGNATURE');
    const used = await db().authChallenge.updateMany({
      where: { ...pending, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    if (used.count !== 1) throw Error('INVALID_CHALLENGE');
    await installSession(collectorId, address, {
      method: 'WALLET_SIWE',
      credential: address,
      adminLogin: true,
    });
    return Response.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (e) {
    return authError(e);
  }
}
