import 'server-only';
import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { verifyMessage, type Hex, type Address } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import {
  assertSigner,
  RECOGNITION_PATH,
  RECOGNITION_STATEMENT,
} from '@/domain/recognition';
import { authHash, cookieOptions, currentSession, rateLimit } from './auth';
import { db } from './db';

const challengeCookie = 'uglydex_recognition_nonce';
const accessCookie = 'uglydex_recognition_session';
const challengeKind = 'RECOGNITION_SIWE';
const accessKind = 'RECOGNITION_ACCESS';
const lifetime = 300;
const sessionLifetime = 3600;

function approved(value: string) {
  try {
    return assertSigner(value);
  } catch {
    return null;
  }
}

// Keep wallet-only access separate from adminActor and collector linking.
export async function recognitionOwner() {
  const token = (await cookies()).get(accessCookie)?.value;
  if (token) {
    const grant = await db().authChallenge.findUnique({
      where: { id: authHash(accessKind + ':' + token) },
    });
    if (
      grant?.kind === accessKind &&
      grant.consumedAt === null &&
      grant.expiresAt > new Date() &&
      approved(grant.subject)
    )
      return 'card-session' as const;
  }

  const session = await currentSession();
  if (session?.authMethod !== 'WALLET_SIWE' || !session.credentialFingerprint)
    return null;
  const wallets = await db().collectorWallet.findMany({
    where: {
      collectorId: session.collectorId,
      chainId: 1,
      status: 'ACTIVE',
      revokedAt: null,
      collector: { mergedIntoCollectorId: null },
    },
    select: { walletAddress: true },
  });
  // A different wallet on the same profile is not proof from the designated owner.
  return wallets.some(
    ({ walletAddress }) =>
      approved(walletAddress) &&
      session.credentialFingerprint ===
        authHash('WALLET_SIWE:' + walletAddress.toLowerCase()),
  )
    ? ('wallet-session' as const)
    : null;
}

function signInMessage(
  address: Address,
  origin: string,
  nonce: string,
  expiresAt: Date,
) {
  const site = new URL(origin);
  return createSiweMessage({
    address,
    domain: site.host,
    uri: site.origin + RECOGNITION_PATH,
    chainId: 1,
    version: '1',
    nonce,
    issuedAt: new Date(expiresAt.getTime() - lifetime * 1000),
    expirationTime: expiresAt,
    statement: RECOGNITION_STATEMENT,
  });
}

export async function recognitionChallenge(value: string, origin: string) {
  const address = approved(value);
  if (!address) throw new Error('INVALID_CHALLENGE');
  await rateLimit('recognition-challenge', 'owner', 15);
  const nonce = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + lifetime * 1000);
  const message = signInMessage(address, origin, nonce, expiresAt);
  await db().authChallenge.create({
    data: {
      id: authHash(challengeKind + ':' + nonce),
      kind: challengeKind,
      subject: address.toLowerCase(),
      message,
      expiresAt,
    },
  });
  (await cookies()).set(challengeCookie, nonce, cookieOptions(lifetime));
  return { message };
}

export async function verifyRecognition(signature: Hex, origin: string) {
  const jar = await cookies();
  const nonce = jar.get(challengeCookie)?.value;
  if (!nonce || !/^[a-f0-9]{64}$/.test(nonce))
    throw new Error('INVALID_CHALLENGE');
  await rateLimit('recognition-verify', 'owner', 15);
  const id = authHash(challengeKind + ':' + nonce);
  const challenge = await db().authChallenge.findUnique({ where: { id } });
  const address = challenge && approved(challenge.subject);
  if (
    !challenge ||
    !address ||
    challenge.kind !== challengeKind ||
    challenge.consumedAt !== null ||
    challenge.expiresAt <= new Date() ||
    challenge.message !==
      signInMessage(address, origin, nonce, challenge.expiresAt)
  )
    throw new Error('INVALID_CHALLENGE');
  const valid = await verifyMessage({
    address,
    message: challenge.message,
    signature,
  }).catch(() => false);
  if (!valid) throw new Error('INVALID_SIGNATURE');

  // Replace the one-use challenge with an unrelated, revocable access token.
  // No AuthSession or collector identity is created or modified.
  const token = randomBytes(32).toString('hex');
  await db().$transaction(async (tx) => {
    const now = new Date();
    const consumed = await tx.authChallenge.deleteMany({
      where: {
        id,
        kind: challengeKind,
        subject: challenge.subject,
        consumedAt: null,
        expiresAt: { gt: now },
      },
    });
    if (consumed.count !== 1) throw new Error('INVALID_CHALLENGE');
    await tx.authChallenge.create({
      data: {
        id: authHash(accessKind + ':' + token),
        kind: accessKind,
        subject: challenge.subject,
        expiresAt: new Date(now.getTime() + sessionLifetime * 1000),
      },
    });
  });
  jar.delete(challengeCookie);
  jar.set(accessCookie, token, cookieOptions(sessionLifetime));
}

export async function endRecognitionAccess() {
  const jar = await cookies();
  const token = jar.get(accessCookie)?.value;
  if (token)
    await db().authChallenge.deleteMany({
      where: { id: authHash(accessKind + ':' + token), kind: accessKind },
    });
  jar.delete(accessCookie);
  jar.delete(challengeCookie);
}
