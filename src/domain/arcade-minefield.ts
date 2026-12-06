import { z } from 'zod';

export const minefieldSize = 25;
export const defaultSettings = {
  enabled: true,
  real: true,
  practice: true,
  entries: [10, 25, 50, 100],
  hazards: [3, 5, 8, 10],
  entryLimit: 100,
  payoutLimit: 85_000_000,
  targetBps: 9500,
  dailyEntryLimit: 2000,
};
export const minefieldSettings = z
  .strictObject({
    enabled: z.boolean(),
    real: z.boolean(),
    practice: z.boolean(),
    entries: z.array(z.number().int().min(1).max(1000)).min(1).max(12),
    hazards: z.array(z.number().int().min(1).max(12)).min(1).max(12),
    entryLimit: z.number().int().min(1).max(1000),
    payoutLimit: z.number().int().min(1).max(99_000_000),
    targetBps: z.number().int().min(5000).max(10_000),
    dailyEntryLimit: z.number().int().min(1).max(100_000),
  })
  .refine(
    (s) =>
      new Set(s.entries).size === s.entries.length &&
      new Set(s.hazards).size === s.hazards.length &&
      s.entries.some(
        (entry) =>
          entry <= s.entryLimit &&
          entry <= s.dailyEntryLimit &&
          s.hazards.some(
            (hazard) =>
              maximumPayout(entry, hazard, s.targetBps) <=
              BigInt(s.payoutLimit) * 100n,
          ),
      ),
    'Use unique values and leave at least one bet that fits the payout and entry limits.',
  );

export type MinefieldSettings = z.infer<typeof minefieldSettings>;
export const minefieldMode = z.enum(['real', 'practice']);
export type MinefieldMode = z.infer<typeof minefieldMode>;
export const minefieldCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    id: z.uuid(),
    mode: minefieldMode,
    entry: z.number().int().min(1).max(1000),
    hazards: z.number().int().min(1).max(12),
    revision: z.number().int().min(0).max(999_999_999),
  }),
  z.strictObject({
    action: z.literal('dig'),
    id: z.uuid(),
    index: z
      .number()
      .int()
      .min(0)
      .max(minefieldSize - 1),
    step: z
      .number()
      .int()
      .min(0)
      .max(minefieldSize - 1),
  }),
  z.strictObject({
    action: z.literal('cashout'),
    id: z.uuid(),
    step: z
      .number()
      .int()
      .min(0)
      .max(minefieldSize - 1),
  }),
  z.strictObject({
    action: z.literal('leave'),
    id: z.uuid(),
    step: z.literal(0),
  }),
]);
export type MinefieldCommand = z.infer<typeof minefieldCommand>;

export function combinations(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  let result = 1n;
  for (let i = 1; i <= Math.min(k, n - k); i++)
    result = (result * BigInt(n - i + 1)) / BigInt(i);
  return result;
}

export function minefieldOdds(hazards: number, safe: number) {
  return {
    surviving: combinations(minefieldSize - hazards, safe),
    total: combinations(minefieldSize, safe),
  };
}

export function minefieldPayout(
  stake: bigint,
  hazards: number,
  safe: number,
  targetBps: number,
) {
  if (!safe) return 0n;
  const { surviving, total } = minefieldOdds(hazards, safe);
  return (stake * BigInt(targetBps) * total) / (10_000n * surviving);
}

export function maximumPayout(
  entry: number,
  hazards: number,
  targetBps: number,
) {
  return minefieldPayout(
    BigInt(entry) * 100n,
    hazards,
    minefieldSize - hazards,
    targetBps,
  );
}

export function boardMessage(id: string, nonce: string, hazards: number[]) {
  return 'minefield-v1|' + id + '|' + nonce + '|' + hazards.join(',');
}

export const minefieldStatuses = [
  'ACTIVE',
  'HAZARD',
  'CASHED_OUT',
  'CLEARED',
  'LEFT',
] as const;
export type MinefieldRoundView = {
  id: string;
  mode: MinefieldMode;
  status: (typeof minefieldStatuses)[number];
  entry: number;
  hazards: number;
  targetBps: number;
  opened: number[];
  commitment: string;
  proof: { nonce: string; hazards: number[] } | null;
  payout: number;
  next: number | null;
  award: number;
  startedAt: string;
};

export type MinefieldView = {
  settings: MinefieldSettings;
  available: boolean;
  balance: number;
  revision: number;
  remainingEntry: number;
  blocked: string | null;
  round: MinefieldRoundView | null;
  history: MinefieldRoundView[];
  stats: {
    played: number;
    escapes: number;
    hits: number;
    bestMultiplier: number;
    mostSafe: number;
    entered: number;
    returned: number;
  };
};
