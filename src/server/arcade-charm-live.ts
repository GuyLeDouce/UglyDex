import 'server-only';
import { z } from 'zod';
import {
  DripReadError,
  exactDripMembers,
  exactMembers,
} from '@/integrations/drip';
import { arcadeAccess, type ArcadeAccess } from './arcade-bridge';
import { db } from './db';
import { dripConfig, dripRead } from './drip-sync';
import { priorDripBindings } from './drip-alignment-revalidation';
import { launchContext } from './launch';

const memberId = /^[a-f0-9]{24}$/i;
const verifiedSources = new Set([
  'VERIFIED_WALLET_LINK',
  'EXACT_DRIP_CREDENTIAL',
  'EXACT_DISCORD_CREDENTIAL',
]);
const memberSearch = z.object({
  data: z.array(z.unknown()),
  meta: z
    .object({
      totalPages: z.number().int().nonnegative().optional(),
      credentials: z
        .object({ access: z.boolean().optional() })
        .optional(),
    })
    .optional(),
});

type Reason =
  | 'consent_required'
  | 'alignment_required'
  | 'identity_conflict'
  | 'identity_unresolved'
  | 'credentials_read_required'
  | 'balance_unavailable'
  | 'rate_limited'
  | 'drip_access_denied'
  | 'unavailable';

const fail = (reason: Reason) => ({ available: false as const, reason });

/**
 * Owner-requested, live read diagnostic. Uses the same verified identity,
 * economy alignment, request budget, exact decimal parser, and read-only
 * DRIP credential as UglyDex. Never changes CHARM or creates a game balance.
 */
export async function liveArcadeCharm(access: ArcadeAccess) {
  try {
    const c = dripConfig();
    const configured = { realm: c.DRIP_REALM_ID, currency: c.DRIP_REALM_POINT_ID };
    const where = {
      realmId_collectorId: {
        realmId: configured.realm,
        collectorId: access.collectorId,
      },
    };
    const consent = () =>
      db().collector.findUnique({
        where: { id: access.collectorId },
        select: { discordTrackingConsent: true },
      });
    const aligned = async () => {
      const state = await db().dripSyncState.findUnique({
        where: { realmId: configured.realm },
        select: {
          alignment: true,
          alignmentHash: true,
          alignmentCommit: true,
          currencyId: true,
          errorCode: true,
        },
      });
      const commit = launchContext().commit;
      return (
        state &&
        commit !== 'unknown' &&
        state.alignmentCommit === commit &&
        !!priorDripBindings(state, configured)
      );
    };
    if ((await consent())?.discordTrackingConsent !== true)
      return fail('consent_required');
    if (!(await aligned())) return fail('alignment_required');

    const prior = await db().dripIdentity.findUnique({ where });
    if (prior?.status === 'CONFLICT') return fail('identity_conflict');
    const mapped =
      prior?.status === 'RESOLVED' &&
      prior.dripMemberId &&
      memberId.test(prior.dripMemberId) &&
      verifiedSources.has(prior.source)
        ? prior.dripMemberId
        : null;
    if (prior?.dripMemberId && !mapped) return fail('identity_unresolved');
    const response = await dripRead((reader) =>
      mapped
        ? reader.searchMembersByDripId([mapped])
        : reader.searchMembers([access.discordId]),
    );
    const parsed = memberSearch.safeParse(response.body);
    if (!parsed.success) return fail('unavailable');
    const body = parsed.data;
    if ((body.meta?.totalPages ?? 1) > 1 || body.data.length > 1)
      return fail('identity_conflict');
    if (!mapped && body.meta?.credentials?.access === false)
      return fail('credentials_read_required');

    const match = mapped
      ? exactDripMembers(body.data, [mapped], configured.currency)[0]
      : exactMembers(body.data, [access.discordId], configured.currency)[0];
    if (!match || match.status === 'UNRESOLVED' || !match.dripMemberId)
      return fail('identity_unresolved');
    if (match.status !== 'RESOLVED') return fail('identity_conflict');
    if (match.balance === null) return fail('balance_unavailable');

    // Revalidate after the network await: logout, consent withdrawal,
    // conflicting identities or a changed alignment must discard the result.
    const current = await arcadeAccess();
    if (
      current?.collectorId !== access.collectorId ||
      current.discordId !== access.discordId ||
      (await consent())?.discordTrackingConsent !== true
    )
      return fail('consent_required');
    if (!(await aligned())) return fail('alignment_required');
    const [latest, owner] = await Promise.all([
      db().dripIdentity.findUnique({ where }),
      db().dripIdentity.findUnique({
        where: {
          realmId_dripMemberId: {
            realmId: configured.realm,
            dripMemberId: match.dripMemberId,
          },
        },
      }),
    ]);
    if (
      latest?.status === 'CONFLICT' ||
      (latest?.dripMemberId && latest.dripMemberId !== match.dripMemberId) ||
      (mapped &&
        (latest?.status !== 'RESOLVED' ||
          latest.dripMemberId !== mapped ||
          !verifiedSources.has(latest.source))) ||
      (owner &&
        (owner.collectorId !== access.collectorId ||
          owner.status === 'CONFLICT'))
    )
      return fail('identity_conflict');

    return {
      available: true as const,
      balance: match.balance,
      observedAt: new Date().toISOString(),
      source: 'DRIP_LIVE_READ' as const,
    };
  } catch (error) {
    if (error instanceof Error && error.message === 'DRIP_BUDGET_WAIT')
      return fail('rate_limited');
    if (error instanceof DripReadError) {
      if (error.message === 'DRIP_HTTP_429') return fail('rate_limited');
      if (['DRIP_HTTP_401', 'DRIP_HTTP_403'].includes(error.message))
        return fail('drip_access_denied');
    }
    return fail('unavailable');
  }
}
