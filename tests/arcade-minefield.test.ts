import { describe, expect, it } from 'vitest';
import {
  boardMessage,
  combinations,
  defaultSettings,
  maximumPayout,
  minefieldCommand,
  minefieldOdds,
  minefieldPayout,
  minefieldRewards,
  minefieldRewardTier,
  minefieldTiers,
  minefieldSettings,
} from '@/domain/arcade-minefield';

describe('Malformed Minefield payout mathematics', () => {
  it('matches sequential probabilities and rounds down for every permitted bet and hazard level', () => {
    expect(minefieldSettings.parse(defaultSettings)).toEqual(defaultSettings);
    for (let hazards = 1; hazards <= 12; hazards++) {
      for (const entry of defaultSettings.entries) {
        for (const units of [8n, 100n]) {
          const stake = BigInt(entry) * units;
          let survive = 1;
          for (let safe = 1; safe <= 25 - hazards; safe++) {
            survive *= (26 - hazards - safe) / (26 - safe);
            const { surviving, total } = minefieldOdds(hazards, safe);
            expect(Number(surviving) / Number(total)).toBeCloseTo(survive, 14);
            const gross = Number(minefieldPayout(stake, hazards, safe, 9500));
            const expected = (Number(stake) * 0.95) / survive;
            expect(gross).toBeLessThanOrEqual(expected + 0.00001);
            expect(expected - gross).toBeLessThan(1.00001);
          }
          expect(maximumPayout(entry, hazards, 9500)).toBe(
            BigInt(entry) * 95n * combinations(25, hazards),
          );
        }
      }
    }
    expect(maximumPayout(100, 10, 9500)).toBeGreaterThan(
      BigInt(defaultSettings.payoutLimit) * 100n,
    );
  });

  it('produces the expected return for seeded uniform boards at attainable cashout depths', () => {
    let state = 0x7e2be121;
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 0x100000000;
    };
    const samples = 150_000;
    for (const hazards of defaultSettings.hazards) {
      for (const stop of [1, 3]) {
        let wins = 0;
        const payout = Number(minefieldPayout(1000n, hazards, stop, 9500));
        for (let trial = 0; trial < samples; trial++) {
          let remaining = hazards;
          for (let tile = 0; tile < 25; tile++) {
            const hazard = random() * (25 - tile) < remaining;
            if (hazard) {
              if (tile < stop) break;
              remaining--;
            }
            if (tile === stop - 1) {
              wins++;
              break;
            }
          }
        }
        const simulated = (wins * payout) / (samples * 1000);
        const odds = minefieldOdds(hazards, stop);
        const theoretical =
          (Number(odds.surviving) * payout) / (Number(odds.total) * 1000);
        expect(Math.abs(simulated - theoretical)).toBeLessThan(0.012);
        expect(theoretical).toBeLessThanOrEqual(0.95);
      }
    }
  });

  it('prices rarity in safe digs while preserving expected value before rounding', () => {
    const drawn = Array.from({ length: 100 }, (_, roll) =>
      minefieldRewardTier(roll),
    );
    for (const tier of minefieldTiers) {
      expect(drawn.filter((result) => result === tier)).toHaveLength(
        minefieldRewards[tier].chance,
      );
    }
    expect(
      drawn.reduce(
        (total, tier) => total + minefieldRewards[tier].adjustment,
        0,
      ),
    ).toBe(0);
    for (let hazards = 1; hazards <= 12; hazards++) {
      for (const scale of [8n, 100n]) {
        const stake = 25n * scale;
        const fullSafe = 25 - hazards;
        const cap = minefieldPayout(
          stake,
          hazards,
          fullSafe,
          9500,
          fullSafe * 47,
        );
        if (scale === 100n)
          expect(maximumPayout(25, hazards, 9500, true)).toBe(cap);
        for (let opened = 1; opened < fullSafe; opened++) {
          for (const total of [-4 * opened, 0, 47 * opened]) {
            const now = Number(
              minefieldPayout(stake, hazards, opened, 9500, total),
            );
            const returns = minefieldTiers.map((tier) =>
              minefieldPayout(
                stake,
                hazards,
                opened + 1,
                9500,
                total + minefieldRewards[tier].adjustment,
              ),
            );
            expect(returns[0]).toBeGreaterThanOrEqual(BigInt(now));
            expect(returns.at(-1)).toBeLessThanOrEqual(cap);
            expect(returns.at(-1)).toBeGreaterThan(returns[0]);
            const continuation =
              ((returns.reduce(
                (sum, value, index) =>
                  sum +
                  Number(value) *
                    minefieldRewards[minefieldTiers[index]].chance,
                0,
              ) /
                100) *
                (fullSafe - opened)) /
              (25 - opened);
            expect(Math.abs(continuation - now)).toBeLessThan(1);
          }
        }
      }
    }
  });

  it('rejects client-supplied payouts, invalid settings and repeated options', () => {
    const id = '8fc203c4-76dd-4f9b-b68a-2a14deb1d4de';
    expect(
      minefieldCommand.safeParse({
        action: 'cashout',
        id,
        step: 1,
        payout: 999_999,
      }).success,
    ).toBe(false);
    expect(
      minefieldCommand.safeParse({ action: 'dig', id, index: 25, step: 0 })
        .success,
    ).toBe(false);
    expect(
      minefieldSettings.safeParse({ ...defaultSettings, entries: [10, 10] })
        .success,
    ).toBe(false);
    expect(
      minefieldSettings.safeParse({ ...defaultSettings, payoutLimit: 5 })
        .success,
    ).toBe(false);
    expect(boardMessage(id, 'abc', [1, 7, 23])).toBe(
      'minefield-v1|' + id + '|abc|1,7,23',
    );
  });
});
