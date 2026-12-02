import type { DripAlignmentBots } from './drip-alignment';

/**
 * Operator-reviewed external bot settings, not inferred from UglyDex's
 * own currency. These non-secret identifiers only authorize a fresh
 * read-only proof; they do not constitute proof by themselves.
 */
export function reviewedDripBootstrapBindings(
  saved: {
    alignment: unknown;
    alignmentHash: string | null;
    alignmentAt: Date | null;
    alignmentCommit: string | null;
    currencyId: string;
    errorCode: string | null;
  },
  configured: { realm: string; currency: string },
  raw: string | undefined,
): DripAlignmentBots | null {
  // Never replace existing, inconsistent or explicitly rejected evidence.
  if (
    saved.alignment != null ||
    saved.alignmentHash !== null ||
    saved.alignmentAt !== null ||
    saved.alignmentCommit !== null ||
    saved.currencyId !== configured.currency ||
    saved.errorCode === 'CHARM_ECONOMY_MISMATCH' ||
    !raw ||
    raw.length > 512
  )
    return null;

  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const row = input as Record<string, unknown>;
  const keys = [
    'uglyBotRealm',
    'uglyBotCurrency',
    'gauntletRealm',
    'gauntletCurrency',
  ] as const;
  if (Object.keys(row).length !== keys.length) return null;
  for (const key of keys) {
    const value = row[key];
    if (
      typeof value !== 'string' ||
      !/^[a-f0-9]{24}$/.test(value) ||
      value !== (key.endsWith('Realm') ? configured.realm : configured.currency)
    )
      return null;
  }
  return {
    uglyBotRealm: row.uglyBotRealm as string,
    uglyBotCurrency: row.uglyBotCurrency as string,
    gauntletRealm: row.gauntletRealm as string,
    gauntletCurrency: row.gauntletCurrency as string,
  };
}
