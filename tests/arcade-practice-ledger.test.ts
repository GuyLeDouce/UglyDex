import { describe, it, expect } from 'vitest';
import {
  creditUnits,
  discoverPracticePortraits,
  purchasePracticeBonus,
  persistentPracticeRules,
  practiceBalanceAfter,
  practiceOperation,
  emptyPracticeState,
  practiceRules,
  practiceStateView,
  verifyPracticePacket,
} from '@/domain/arcade-practice-ledger';
const grid = Array.from({ length: 5 }, () => [0, 1, 2]);
function fixture(win = 7.125) {
  return {
    practice: true,
    bet: 25,
    free: false,
    priorCharge: 0,
    rules: practiceRules,
    state: { ...emptyPracticeState(), balance: 0, revision: 2, last: win },
    result: {
      initialGrid: grid,
      grid,
      finalGrid: grid,
      wins: [],
      waves: [],
      totalWin: win,
      roundPayout: win,
      freeAward: 0,
      charged: false,
      nextCharge: 0,
      overload: 0,
      maxWinHit: false,
      factor: 1,
      mawReel: null,
    },
  };
}
describe('isolated practice accounting', () => {
  it('starts at zero with no implicit funding', () => {
    expect(practiceStateView(0n, 0, emptyPracticeState()).balance).toBe(0);
  });
  it('keeps exact eighth-credit awards', () => {
    expect(creditUnits(7.125)).toBe(57n);
    expect(practiceBalanceAfter(800n, 200n, 57n)).toBe(657n);
  });
  it('refuses invalid and unaffordable amounts', () => {
    for (const n of [-1, Infinity, NaN, 0.01, 1000000001])
      expect(() => creditUnits(n)).toThrow();
    expect(() => practiceBalanceAfter(0n, 8n, 80n)).toThrow();
    expect(() => practiceBalanceAfter(8000000000n, 0n, 8n)).toThrow();
  });
  it('accepts only the explicit funding and spin DTOs', () => {
    expect(
      practiceOperation.safeParse({
        kind: 'FUND',
        revision: 0,
        amount: 1000,
        confirm: 'PRACTICE_ONLY',
      }).success,
    ).toBe(true);
    expect(
      practiceOperation.safeParse({ kind: 'SPIN', revision: 1, bet: 25 })
        .success,
    ).toBe(true);
    for (const input of [
      { kind: 'FUND', revision: 0, amount: 1 },
      { kind: 'FUND', revision: 0, amount: 10001, confirm: 'PRACTICE_ONLY' },
      { kind: 'SPIN', revision: 1, bet: 25, state: { free: 10 } },
      { kind: 'SPIN', revision: 1, bet: 25, award: 100000 },
      { kind: 'SPIN', revision: 1, bet: 25, discordId: 'other' },
      { kind: 'SPIN', revision: 1, bet: 11 },
      { kind: 'EXCHANGE', amount: 1000, revision: 1 },
      { kind: 'BUY_BONUS', revision: 1, bet: 25 },
      { kind: 'BUY_BONUS', revision: 1, bet: 25, confirm: 'CHARM' },
      {
        kind: 'BUY_BONUS',
        revision: 1,
        bet: 25,
        confirm: 'PRACTICE_ONLY',
        amount: 0,
      },
    ])
      expect(practiceOperation.safeParse(input).success).toBe(false);
  });
  it('uses only a validated server outcome', () => {
    const result = verifyPracticePacket(fixture(), emptyPracticeState(), 25, 1);
    expect(result.stake).toBe(200n);
    expect(result.award).toBe(57n);
    expect(result.next.last).toBe(7.125);
  });
  it('rejects revision, bet, rule, payout and state mismatches', () => {
    const base = fixture();
    for (const raw of [
      { ...base, practice: false },
      { ...base, bet: 50 },
      { ...base, state: { ...base.state, revision: 7 } },
      { ...base, state: { ...base.state, balance: 1 } },
      { ...base, rules: { ...base.rules, buyMultiple: 20 } },
      {
        ...base,
        result: { ...base.result, totalWin: 500000, roundPayout: 500000 },
      },
      { ...base, result: { ...base.result, roundPayout: 1000 } },
      { ...base, state: { ...base.state, free: 3 } },
    ])
      expect(() =>
        verifyPracticePacket(raw, emptyPracticeState(), 25, 1),
      ).toThrow();
  });
  it('charges no stake for an earned portal continuation', () => {
    const prior = {
      ...emptyPracticeState(),
      free: 2,
      roundPaid: 10,
      bonusTotal: 1.125,
    };
    const p = fixture();
    const result = verifyPracticePacket(
      {
        ...p,
        free: true,
        state: { ...p.state, free: 1, roundPaid: 17.125 },
        result: { ...p.result, roundPayout: 17.125, mawReel: 2 },
      },
      prior,
      25,
      1,
    );
    expect(result.stake).toBe(0n);
    expect(result.next.bonusTotal).toBe(8.25);
  });
});

describe('Feeding Frenzy practice and saved archive', () => {
  it('prices the explicit purchase and starts three free spins without an award', () => {
    const prior = {
      ...emptyPracticeState(),
      archive: [4],
      charges: { '25': 2 },
    };
    expect(
      practiceOperation.safeParse({
        kind: 'BUY_BONUS',
        revision: 1,
        bet: 25,
        confirm: 'PRACTICE_ONLY',
      }).success,
    ).toBe(true);
    expect(persistentPracticeRules.buyMultiple).toBe(20);
    const purchase = purchasePracticeBonus(prior, 25);
    expect(purchase.stake).toBe(4000n);
    expect(purchase.next).toMatchObject({
      free: 3,
      bet: 25,
      last: 0,
      roundPaid: 0,
      bonusTotal: 0,
      archive: [4],
      charges: { '25': 2 },
    });
    expect(() => purchasePracticeBonus(purchase.next, 25)).toThrow();
    expect(() => practiceBalanceAfter(3999n, purchase.stake, 0n)).toThrow();
  });
  it('uses only the devoured server reel and deduplicates discoveries', () => {
    const p = fixture();
    const free = { ...p, free: true, result: { ...p.result, mawReel: 2 } };
    expect(discoverPracticePortraits([4, 1], free)).toEqual([0, 1, 2, 4]);
    expect(discoverPracticePortraits([4], p)).toEqual([4]);
    expect(
      discoverPracticePortraits([4], { free: true, result: { mawReel: 2 } }),
    ).toEqual([4]);
  });
});
