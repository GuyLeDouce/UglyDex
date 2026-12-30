import 'server-only';
import { adminWallets } from './admin-wallets';
import { currentSession, authHash } from './auth';
import { configuredAdminOwner } from '@/domain/admin-profiles';
import { db } from './db';
import { readEnv } from './env';
export async function adminActor() {
  const env = readEnv();
  const owner = configuredAdminOwner(
    env.ADMIN_OWNER_DISCORD_ID,
    env.ADMIN_DISCORD_IDS,
  );
  if (!owner) return null;
  const s = await currentSession();
  if (s?.authMethod === 'WALLET_SIWE') {
    const wallet = adminWallets().find(
      (address) =>
        s.credentialFingerprint === authHash('WALLET_SIWE:' + address),
    );
    if (!wallet) return null;
    // Only a fresh, explicit admin sign-in receives a session-bound grant.
    const grant = await db().authChallenge.findFirst({
      where: {
        id: authHash('wallet-admin:' + s.tokenHash),
        kind: 'wallet-admin-grant',
        subject: wallet,
        collectorId: s.collectorId,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!grant) return null;
    const active = await db().collectorWallet.findFirst({
      where: {
        collectorId: s.collectorId,
        chainId: 1,
        walletAddress: wallet,
        status: 'ACTIVE',
        revokedAt: null,
        collector: { mergedIntoCollectorId: null },
      },
      select: { id: true },
    });
    return active ? 'collector:' + s.collectorId : null;
  }
  if (s?.authMethod === 'WORK_ADMIN') {
    const issuer = await db().externalIdentity.findUnique({
      where: {
        provider_externalId: { provider: 'DISCORD', externalId: owner },
      },
      select: { collectorId: true, authenticatedAt: true },
    });
    return issuer?.authenticatedAt &&
      s.credentialFingerprint === authHash('WORK_ADMIN:' + issuer.collectorId)
      ? 'work:' + s.collectorId
      : null;
  }
  if (
    !s ||
    s.authMethod !== 'DISCORD_OAUTH' ||
    s.credentialFingerprint !== authHash(`DISCORD_OAUTH:${owner}`)
  )
    return null;
  const identity = await db().externalIdentity.findFirst({
    where: {
      collectorId: s.collectorId,
      provider: 'DISCORD',
      externalId: owner,
      authenticatedAt: { not: null },
    },
  });
  return identity ? `collector:${s.collectorId}` : null;
}

// Eligibility only controls the sign-in prompt. Never use this as authorization.
export async function adminLoginCandidate(address?: string) {
  const session = await currentSession();
  const allowed = adminWallets();
  if (
    !session ||
    !allowed.length ||
    session.authMethod === 'WORK_ADMIN' ||
    (address && !allowed.includes(address))
  )
    return null;
  const wallet = await db().collectorWallet.findFirst({
    where: {
      collectorId: session.collectorId,
      chainId: 1,
      walletAddress: address ?? { in: allowed },
      status: 'ACTIVE',
      revokedAt: null,
      collector: { mergedIntoCollectorId: null },
    },
    select: { id: true },
  });
  return wallet ? session : null;
}
