import { z } from 'zod';
import { mawBets } from './arcade-maw-pilot';

export const practiceBets = [5, 10, 25, 50, 100, 250, 500, 1000] as const;
export const practiceMaxUnits = 8000000000;
export const practiceMaxRevision = 999999999;
export const practiceRules = {
  bets: [...practiceBets],
  defaultBet: 25,
  extendedLadder: true,
  buyMultiple: null,
};
// Original public-client default; used only with non-redeemable practice credits.
export const practiceBonusPrice = 20;
export const persistentPracticeRules = {
  ...practiceRules,
  buyMultiple: practiceBonusPrice,
};
const revision = z
  .number()
  .int()
  .min(0)
  .max(practiceMaxRevision - 1);
const bet = z
  .number()
  .int()
  .refine((n) => practiceBets.some((v) => v === n));
export const practiceOperation = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('FUND'),
    revision,
    amount: z.number().int().min(1).max(10000),
    confirm: z.literal('PRACTICE_ONLY'),
  }),
  z.strictObject({ kind: z.literal('SPIN'), revision, bet }),
  z
    .strictObject({
      kind: z.literal('MAW_ROUND'),
      revision,
      requestId: z.uuid(),
      bet: z.literal(mawBets),
      portalBoost: z.boolean(),
      buyBonus: z.boolean(),
    })
    .refine((round) => !(round.portalBoost && round.buyBonus)),
  z.strictObject({
    kind: z.literal('BUY_BONUS'),
    revision,
    bet,
    confirm: z.literal('PRACTICE_ONLY'),
  }),
]);
export type PracticeOperation = z.infer<typeof practiceOperation>;

export const practiceGameState = z.object({
  bet,
  free: z.number().int().min(0).max(60),
  last: z.number().nonnegative().max(4444000),
  bonusTotal: z.number().nonnegative().max(4444000),
  charges: z.record(z.string(), z.number().int().min(0).max(2)),
  portalWaves: z.number().int().min(0).max(10000),
  roundPaid: z.number().nonnegative().max(4444000),
  mawRemainder: z.number().int().min(0).max(24).optional(),
  archive: z.array(z.number().int().min(0).max(4)).max(5).optional(),
});
export type PracticeGameState = z.infer<typeof practiceGameState>;

export function emptyPracticeState(): PracticeGameState {
  return {
    bet: 25,
    free: 0,
    last: 0,
    bonusTotal: 0,
    charges: {},
    portalWaves: 0,
    roundPaid: 0,
    archive: [],
  };
}

// All published line awards and cascade multipliers are exact multiples
// of an eighth of a practice credit for the fixed bet set.
export function creditUnits(value: number) {
  const units = value * 8;
  if (!Number.isSafeInteger(units) || units < 0 || units > practiceMaxUnits)
    throw Error('PRACTICE_AMOUNT_INVALID');
  return BigInt(units);
}
export function practiceBalanceAfter(
  before: bigint,
  stake: bigint,
  award: bigint,
) {
  const after = before - stake + award;
  if (
    stake < 0n ||
    award < 0n ||
    before < stake ||
    after > BigInt(practiceMaxUnits)
  )
    throw Error('PRACTICE_BALANCE_LIMIT');
  return after;
}
export function practiceStateView(
  units: bigint,
  rev: number,
  state: PracticeGameState,
) {
  return { ...state, balance: Number(units) / 8, revision: rev };
}

const grid = z
  .array(z.array(z.number().int().min(0).max(6)).length(3))
  .length(5);
const win = z
  .object({
    symbol: z.number().int().min(0).max(4),
    cells: z
      .array(
        z.tuple([
          z.number().int().min(0).max(4),
          z.number().int().min(0).max(2),
        ]),
      )
      .max(5),
    amount: z.number().nonnegative(),
  })
  .passthrough();
const result = z
  .object({
    initialGrid: grid,
    grid,
    finalGrid: grid,
    wins: z.array(win),
    waves: z.array(
      z
        .object({
          board: grid,
          next: grid,
          wins: z.array(win),
          multiplier: z.number().positive(),
          amount: z.number().nonnegative(),
          origins: z
            .array(z.array(z.number().int().min(0).max(2).nullable()).length(3))
            .length(5),
        })
        .passthrough(),
    ),
    totalWin: z.number().nonnegative(),
    roundPayout: z.number().nonnegative(),
    freeAward: z.number().int().min(0).max(3),
    charged: z.boolean(),
    nextCharge: z.number().int().min(0).max(2),
    overload: z.number().int().nonnegative(),
    maxWinHit: z.boolean(),
    factor: z.number().positive(),
    mawReel: z.number().int().min(0).max(4).nullable(),
  })
  .passthrough();
const packetSchema = z
  .object({
    practice: z.literal(true),
    bet,
    free: z.boolean(),
    priorCharge: z.number().int().min(0).max(2),
    result,
    state: practiceGameState.extend({
      balance: z.literal(0),
      revision: z.number().int(),
      free: z.number().int().min(0).max(61),
    }),
    rules: z.object({
      bets: z.array(z.number()),
      defaultBet: z.literal(25),
      extendedLadder: z.literal(true),
      buyMultiple: z.null(),
    }),
  })
  .passthrough();

/** Accept only the signed-bridge server's bounded practice outcome. */
export function verifyPracticePacket(
  raw: unknown,
  prev: PracticeGameState,
  selectedBet: number,
  rev: number,
) {
  const p = packetSchema.parse(raw);
  const free = prev.free > 0;
  const actualBet = free ? prev.bet : selectedBet;
  if (
    p.bet !== actualBet ||
    p.free !== free ||
    p.state.bet !== actualBet ||
    p.state.revision !== rev + 1 ||
    p.result.totalWin > 4444 * actualBet ||
    p.result.roundPayout > 4444 * actualBet ||
    p.result.roundPayout !== (free ? prev.roundPaid : 0) + p.result.totalWin ||
    ![0, free ? 2 : 3].includes(p.result.freeAward) ||
    p.state.last !== p.result.totalWin ||
    p.state.free !==
      (p.result.maxWinHit
        ? 0
        : free
          ? prev.free - 1 + p.result.freeAward
          : p.result.freeAward) ||
    (free && p.result.mawReel === null) ||
    p.rules.bets.join(',') !== practiceBets.join(',')
  )
    throw Error('PRACTICE_OUTCOME_INVALID');
  const award = creditUnits(p.result.totalWin);
  const stake = free ? 0n : creditUnits(actualBet);
  const next = practiceGameState.parse({
    ...p.state,
    free: Math.min(60, p.state.free),
  });
  // Preserve fractional bonus totals even if the legacy practice adapter
  // truncated its display-only accumulator.
  if (free) next.bonusTotal = prev.bonusTotal + p.result.totalWin;
  next.archive = discoverPracticePortraits(prev.archive ?? [], p);
  return { packet: p, next, stake, award };
}

/** Archive only portraits from an actual server-resolved devoured reel. */
export function discoverPracticePortraits(
  previous: number[],
  packet: unknown,
): number[] {
  const source = z.object({ free: z.literal(true), result }).safeParse(packet);
  const found = new Set(previous);
  if (source.success && source.data.result.mawReel !== null) {
    for (const symbol of source.data.result.initialGrid[
      source.data.result.mawReel
    ])
      if (symbol < 5) found.add(symbol);
  }
  return [...found].sort((a, b) => a - b);
}

/** Purchase starts a bonus with zero prior payout; no forced winning result. */
export function purchasePracticeBonus(
  previous: PracticeGameState,
  selectedBet: number,
) {
  if (previous.free > 0 || !practiceBets.some((b) => b === selectedBet))
    throw Error('PRACTICE_BONUS_UNAVAILABLE');
  return {
    stake: creditUnits(selectedBet * practiceBonusPrice),
    next: {
      ...previous,
      bet: selectedBet,
      free: 3,
      last: 0,
      bonusTotal: 0,
      portalWaves: 0,
      roundPaid: 0,
    },
  };
}
