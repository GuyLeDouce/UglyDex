import 'server-only';
import { db } from './db';
import { dripConfig } from './drip-sync';

/**
 * Read-only view of UglyDex's own already-synced DRIP balance row. No DRIP
 * calls, no secrets, no writes. Display only: never used for game credit.
 */
export async function dripBalanceView(collectorId: string) {
  try {
    const c = dripConfig();
    const row = await db().charmBalance.findUnique({
      where: {
        collectorId_realmId_currencyId: {
          collectorId,
          realmId: c.DRIP_REALM_ID,
          currencyId: c.DRIP_REALM_POINT_ID,
        },
      },
      select: { balance: true, status: true, observedAt: true },
    });
    if (!row || row.status !== 'CURRENT' || row.balance === null)
      return { available: false as const };
    return {
      available: true as const,
      balance: row.balance.toString(),
      observedAt: row.observedAt?.toISOString() ?? null,
    };
  } catch {
    return { available: false as const };
  }
}
