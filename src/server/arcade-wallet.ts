import 'server-only';
import { db } from './db';
import { charmBalance, dripConfig } from './drip-sync';

/**
 * Read-only view of the existing consent-aware CHARM projection. Never
 * refreshes DRIP, creates a balance, or authorizes a game transaction.
 */
export async function dripBalanceView(collectorId: string) {
  const unavailable = { available: false as const };
  try {
    const view = await charmBalance(collectorId, false);
    if (
      view.stale ||
      view.status !== 'CURRENT' ||
      view.balance === null ||
      !view.updatedAt
    )
      return unavailable;

    const c = dripConfig();
    const row = await db().charmBalance.findUnique({
      where: {
        collectorId_realmId_currencyId: {
          collectorId,
          realmId: c.DRIP_REALM_ID,
          currencyId: c.DRIP_REALM_POINT_ID,
        },
      },
      select: {
        balance: true,
        status: true,
        observedAt: true,
        collector: { select: { discordTrackingConsent: true } },
        dripIdentity: {
          select: {
            collectorId: true,
            realmId: true,
            status: true,
            dripMemberId: true,
          },
        },
      },
    });
    if (
      !row ||
      row.collector.discordTrackingConsent !== true ||
      row.dripIdentity.collectorId !== collectorId ||
      row.dripIdentity.realmId !== c.DRIP_REALM_ID ||
      row.dripIdentity.status !== 'RESOLVED' ||
      !row.dripIdentity.dripMemberId ||
      row.status !== 'CURRENT' ||
      row.balance?.toString() !== view.balance ||
      !row.observedAt ||
      row.observedAt.toISOString() !== view.updatedAt ||
      Date.now() - +row.observedAt > c.DRIP_STALE_AFTER_MS
    )
      return unavailable;

    return {
      available: true as const,
      balance: view.balance,
      observedAt: view.updatedAt,
    };
  } catch {
    return unavailable;
  }
}
