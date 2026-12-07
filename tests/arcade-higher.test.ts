import { describe, expect, it } from 'vitest';
import snapshot from '../data/squigs.json';
import {
  higherCard,
  higherCommand,
  higherDeck,
  higherDraw,
  higherOffer,
  higherProof,
  initialHigherFactor,
} from '@/domain/arcade-higher';

const cards = snapshot.records.map((r) =>
  higherCard.parse({
    tokenId: r.tokenId,
    name: r.name,
    points: r.uglyPoints,
    rarity: r.rarityTier,
    species: r.traits.Type || null,
    og: r.og,
    legendary: r.legendary,
    traits: r.traits,
  }),
);
const deck = higherDeck(cards);

describe('Higher or Uglier deck and quotes', () => {
  it('enumerates every eligible card exactly once, excluding every tie for every score', () => {
    for (const [points, { lower, higher }] of deck.groups) {
      const eligible = deck.sorted.filter((card) => card.points !== points);
      expect(eligible.length).toBe(lower + higher);
      expect(
        eligible.slice(0, lower).every((card) => card.points < points),
      ).toBe(true);
      for (let n = 0; n < eligible.length; n++) {
        if (
          higherDraw(deck, lower, higher, n).tokenId !== eligible[n].tokenId
        ) {
          throw new Error('Incorrect deck offset');
        }
      }
    }
  });

  it('applies return once, floors only the payable quote, and identifies gross losses', () => {
    const first = higherOffer(initialHigherFactor(9500), 10000n, 3, 10);
    expect(first.award).toBe(31666n);
    expect(higherOffer(initialHigherFactor(9500), 10000n, 7, 10).award).toBe(
      13571n,
    );
    expect(higherOffer(first, 10000n, 1, 2).award).toBe(63333n);
    expect(
      higherOffer(initialHigherFactor(9500), 10000n, 99, 100).award,
    ).toBeLessThan(10000n);
  });

  it('checks adaptive stopping and a no-clipping payout cap on 240,000 seeded paths', () => {
    let rng = 0x75a1f309;
    const random = (total: number) => {
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      return Math.floor(((rng >>> 0) / 0x100000000) * total);
    };
    const stake = 2500n;
    const cap = 30000n;
    const sample = deck.sorted.filter((item) => {
      const counts = deck.groups.get(item.points)!;
      return counts.lower && counts.higher;
    });
    for (const stop of [1, 4]) {
      let totalPaid = 0;
      const trials = 120000;
      for (let trial = 0; trial < trials; trial++) {
        let points = sample[random(sample.length)].points;
        let factor = initialHigherFactor(9500);
        let gross = 0n;
        for (let step = 0; step < stop; step++) {
          const { lower, higher } = deck.groups.get(points)!;
          if (!lower || !higher || (step && gross >= 7000n)) break;
          const total = lower + higher;
          const direction = higher >= lower;
          const quote = higherOffer(
            factor,
            stake,
            direction ? higher : lower,
            total,
          );
          if (quote.award > cap) break;
          const drawn = higherDraw(deck, lower, higher, random(total));
          if (drawn.points > points !== direction) {
            gross = 0n;
            break;
          }
          factor = quote;
          gross = quote.award;
          points = drawn.points;
        }
        totalPaid += Number(gross);
      }
      expect(
        Math.abs(totalPaid / (trials * Number(stake)) - 0.95),
      ).toBeLessThan(0.014);
    }
  });

  it('binds the proof to the exact version, card and step and disallows client-supplied outcomes', () => {
    const id = '8fc203c4-76dd-4f9b-b68a-2a14deb1d4de';
    expect(higherProof(id, 'deck', 2, 1, 4, 'secret')).toBe(
      'higher-or-uglier-v1|' + id + '|deck|2|1|4|secret',
    );
    expect(
      higherCommand.safeParse({
        action: 'predict',
        id,
        step: 0,
        direction: 'higher',
        next: 4,
      }).success,
    ).toBe(false);
    expect(
      higherCommand.safeParse({ action: 'collect', id, step: 0, award: 999 })
        .success,
    ).toBe(false);
  });
});
