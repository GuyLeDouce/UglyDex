import 'server-only';
import { cache } from 'react';
import { normalizeWallet, SQUIGS_CONTRACT } from '@/domain/validation';
import { rpc, squigsAbi } from '@/integrations/blockchain';
import { currentSession } from './auth';
import { db } from './db';

/** Grant access from a signed-in collector's own, currently funded Ethereum wallets. */
export const currentSquigHolder = cache(async () => {
  const session = await currentSession();
  if (
    !session ||
    !session.credentialFingerprint ||
    (session.authMethod !== 'WALLET_SIWE' &&
      session.authMethod !== 'DISCORD_OAUTH')
  )
    return null;

  const wallets = await db().collectorWallet.findMany({
    where: {
      collectorId: session.collectorId,
      collector: { mergedIntoCollectorId: null },
      chainId: 1,
      status: 'ACTIVE',
      revokedAt: null,
    },
    select: { id: true, source: true, walletAddress: true },
  });
  const directProofs = wallets.filter(({ source }) => source === 'SIWE');
  const supportWallets = wallets.filter(
    ({ source }) => source === 'ADMIN_SUPPORT',
  );
  // A support-linked wallet can later be signed without changing its original source.
  const signedSupportWallets = supportWallets.length
    ? await db().historicalIdentityAttribution.findMany({
        where: {
          sourceKey: { in: supportWallets.map(({ id }) => 'credential:' + id) },
          collectorId: session.collectorId,
          chainId: 1,
          source: 'SIWE',
          status: 'VERIFIED',
          confidence: 'SIGNED',
          effectiveTo: null,
        },
        select: { walletAddress: true },
      })
    : [];
  const verified = [...directProofs, ...signedSupportWallets];
  if (!verified.length) return null;

  const balances = await rpc()
    .multicall({
      blockTag: 'latest',
      contracts: verified.map(({ walletAddress }) => ({
        address: SQUIGS_CONTRACT,
        abi: squigsAbi,
        functionName: 'balanceOf' as const,
        args: [normalizeWallet(walletAddress)] as const,
      })),
    })
    .catch(() => []);
  return balances.some(
    (balance) => balance.status === 'success' && balance.result > 0n,
  )
    ? session
    : null;
});
