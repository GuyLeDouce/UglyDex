import { z } from 'zod';

export const higherDirections = ['higher', 'lower'] as const;
export const higherDirection = z.enum(higherDirections);
export const higherMode = z.enum(['practice', 'real']);
export type HigherMode = z.infer<typeof higherMode>;
export const higherStatuses = z.enum([
  'ACTIVE',
  'LOST',
  'COLLECTED',
  'LIMIT',
  'LEFT',
]);

export const higherSettings = z
  .strictObject({
    enabled: z.boolean(),
    practice: z.boolean(),
    real: z.boolean(),
    entries: z.array(z.number().int().min(1).max(1000)).min(1).max(12),
    entryLimit: z.number().int().min(1).max(1000),
    payoutLimit: z.number().int().min(2).max(99_000_000),
    predictions: z.number().int().min(1).max(20),
    targetBps: z.number().int().min(5000).max(10_000),
  })
  .refine(
    (s) =>
      new Set(s.entries).size === s.entries.length &&
      s.entries.some(
        (entry) => entry <= s.entryLimit && s.payoutLimit >= 2 * entry,
      ),
    'Use distinct entries and allow at least one entry of half the payout limit or less.',
  );

export type HigherSettings = z.infer<typeof higherSettings>;
export const defaultHigherSettings: HigherSettings = {
  enabled: true,
  practice: true,
  real: true,
  entries: [10, 25, 50, 100, 250, 500, 1000],
  entryLimit: 1000,
  payoutLimit: 5000,
  predictions: 20,
  targetBps: 9500,
};

const tokenId = z.number().int().min(1).max(4444);
export const higherCard = z.object({
  tokenId,
  name: z.string().min(1),
  points: z.number().int().positive(),
  rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']),
  species: z.string().nullable(),
  og: z.boolean(),
  legendary: z.boolean(),
  traits: z.record(z.string(), z.string()),
});
export type HigherCard = z.infer<typeof higherCard>;
export type HigherDirection = z.infer<typeof higherDirection>;

const step = z.number().int().min(0).max(20);
export const higherCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    id: z.uuid(),
    mode: higherMode,
    entry: z.number().int().min(1).max(1000),
    revision: z.number().int().min(0).max(999_999_999),
  }),
  z.strictObject({
    action: z.literal('predict'),
    id: z.uuid(),
    step,
    direction: higherDirection,
  }),
  z.strictObject({ action: z.literal('collect'), id: z.uuid(), step }),
  z.strictObject({
    action: z.literal('leave'),
    id: z.uuid(),
    step: z.literal(0),
  }),
]);
export type HigherCommand = z.infer<typeof higherCommand>;

export function higherDeck(cards: HigherCard[]) {
  const sorted = [...cards].sort(
    (a, b) => a.points - b.points || a.tokenId - b.tokenId,
  );
  const byId = new Map(sorted.map((card) => [card.tokenId, card]));
  const groups = new Map<number, { lower: number; higher: number }>();
  for (let start = 0; start < sorted.length;) {
    let end = start + 1;
    while (end < sorted.length && sorted[end].points === sorted[start].points)
      end++;
    groups.set(sorted[start].points, {
      lower: start,
      higher: sorted.length - end,
    });
    start = end;
  }
  if (byId.size !== sorted.length || groups.size < 3)
    throw new Error('Invalid Higher or Uglier deck.');
  return { sorted, groups, byId };
}
export type HigherDeck = ReturnType<typeof higherDeck>;

export function higherDraw(
  deck: HigherDeck,
  lower: number,
  higher: number,
  index: number,
) {
  return deck.sorted[
    index < lower ? index : index + deck.sorted.length - lower - higher
  ];
}

const integer = z.string().regex(/^\d{1,100}$/);
export const initialHigherFactor = (bps: number) => ({
  numerator: String(bps),
  denominator: '10000',
});
type Factor = ReturnType<typeof initialHigherFactor>;

export function higherOffer(
  factor: Factor,
  entry: bigint,
  eligible: number,
  total: number,
) {
  const numerator = BigInt(factor.numerator) * BigInt(total);
  const denominator = BigInt(factor.denominator) * BigInt(eligible);
  return {
    numerator: String(numerator),
    denominator: String(denominator),
    award: (entry * numerator) / denominator,
  };
}

export function higherProof(
  round: string,
  deck: string,
  step: number,
  current: number,
  next: number,
  nonce: string,
) {
  return ['higher-or-uglier-v1', round, deck, step, current, next, nonce].join(
    '|',
  );
}

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const higherState = z.object({
  initial: tokenId,
  current: tokenId,
  targetBps: z.number().int().min(5000).max(10_000),
  limit: z.number().int().min(1).max(20),
  factor: z.object({ numerator: integer, denominator: integer }),
  pending: z.object({ id: tokenId, nonce: hash, hash }).nullable(),
  history: z
    .array(
      z.object({
        from: tokenId,
        to: tokenId,
        nonce: hash,
        hash,
        chosen: higherDirection,
        correct: z.boolean(),
        eligible: z.number().int().positive(),
        total: z.number().int().positive(),
        potentialUnits: integer,
      }),
    )
    .max(20),
});
export type HigherState = z.infer<typeof higherState>;

export type HigherRoundView = {
  id: string;
  deck: string;
  status: z.infer<typeof higherStatuses>;
  entry: number;
  targetBps: number;
  limit: number;
  correct: number;
  gross: number;
  award: number;
  step: number;
  initial: HigherCard;
  current: HigherCard;
  commitment: string | null;
  history: (HigherState['history'][number] & {
    previous: HigherCard;
    revealed: HigherCard;
  })[];
  options: {
    direction: HigherDirection;
    probability: number;
    gross: number | null;
    multiplier: number | null;
  }[];
  createdAt: string;
};

export type HigherView = {
  settings: HigherSettings;
  balance: number;
  revision: number;
  blocked: string | null;
  round: HigherRoundView | null;
  history: HigherRoundView[];
  archive: {
    count: number;
    total: number;
    covered: number;
    legendary: number;
    species: string[];
    rarities: string[];
    cards: Pick<HigherCard, 'tokenId' | 'rarity' | 'points' | 'species'>[];
  };
  stats: {
    rounds: number;
    attempts: number;
    correct: number;
    streak: number;
    multiplier: number;
    entered: number;
    paid: number;
  };
};
