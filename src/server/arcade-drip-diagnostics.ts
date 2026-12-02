import 'server-only';
import { db } from './db';
import { dripConfig } from './drip-sync';
import { priorDripBindings } from './drip-alignment-revalidation';
import { launchContext } from './launch';

const safeCode = (value: string | null | undefined) =>
  value && /^(DRIP_[A-Z0-9_]+|WALLET_LINKS_[A-Z0-9_]+|CHARM_ECONOMY_MISMATCH)$/.test(value)
    ? value
    : value
      ? 'REVIEW_REQUIRED'
      : null;

/** Only render for the verified owner. Never return credentials or member IDs. */
export async function arcadeDripDiagnostics() {
  try {
    const c = dripConfig();
    const configured = { realm: c.DRIP_REALM_ID, currency: c.DRIP_REALM_POINT_ID };
    const state = await db().dripSyncState.findUnique({
      where: { realmId: configured.realm },
    });
    const commit = launchContext().commit;
    const bindings = state ? priorDripBindings(state, configured) : null;
    const reason =
      !state
        ? 'No DRIP synchronization state'
        : state.currencyId !== configured.currency ||
            state.errorCode === 'CHARM_ECONOMY_MISMATCH'
          ? 'Known economy mismatch'
          : !state.alignmentHash || !state.alignment
            ? 'Missing reviewed alignment evidence'
            : !bindings
              ? 'Stored alignment evidence failed validation'
              : commit === 'unknown'
                ? 'Web deployment commit unknown'
                : state.alignmentCommit !== commit
                  ? 'Alignment belongs to a different release'
                  : 'Verified for this release';
    const now = new Date();
    const month = now.toISOString().slice(0, 7);
    return {
      available: true as const,
      reason,
      webCommit: commit === 'unknown' ? commit : commit.slice(0, 12),
      alignmentCommit:
        state?.alignmentCommit && /^[a-f0-9]{7,40}$/.test(state.alignmentCommit)
          ? state.alignmentCommit.slice(0, 12)
          : null,
      alignmentAt: state?.alignmentAt?.toISOString() ?? null,
      lastSuccessAt: state?.lastSuccessAt?.toISOString() ?? null,
      nextRequestAt: state?.nextRequestAt?.toISOString() ?? null,
      lastError: safeCode(state?.errorCode),
      monthRequests: state?.month === month ? state.monthRequests : 0,
    };
  } catch {
    return { available: false as const };
  }
}
