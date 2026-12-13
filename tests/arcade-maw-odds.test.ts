import { describe, expect, it } from 'vitest';
import { mawRound, maxFreeSpins, WILD } from '../public/arcade/maw/engine.js';

describe('Enter the Maw wild odds', () => {
  const draw = (roll: number) => (max: number) => (max === 1000 ? roll : 0);

  it('awards a Mutation Wild at a newly eligible standard roll', () => {
    expect(mawRound(draw(960)).frames[0].board[0][0].id).toBe(WILD);
  });

  it('uses the separate wild range for Portal Boost and Feeding Frenzy', () => {
    const boosted = mawRound(draw(951), { portalBoost: true });
    const frenzy = mawRound(draw(960), { buyBonus: true });

    expect(boosted.frames[0].board[0][0].id).toBe(0);
    expect(frenzy.frames[0].rollBoard?.[0][0].id).toBe(0);
  });
});

describe('Feeding Frenzy Portal awards', () => {
  function openingPortals(count: number) {
    let tiles = 0;
    let regular = 0;
    const picks = [10, 35, 55, 75, 95];
    return (max: number) => {
      if (max === 1000) return tiles++ < count ? 990 : 500;
      return max === 100 ? picks[regular++ % picks.length] : 0;
    };
  }

  it.each([3, 4, 5])(
    'starts with %i plus two spins on a qualifying paid board',
    (count) => {
      const round = mawRound(openingPortals(count));
      expect(round.initialFreeSpins).toBe(count + 2);
      expect(round.frames.at(-1)?.freeSpin).toBe(count + 2);
    },
  );

  it.each([3, 4, 5])(
    'adds %i spins once even if the same Portals survive a cascade',
    (count) => {
      const round = mawRound(openingPortals(count), { buyBonus: true });
      const openingSpin = round.frames.filter((frame) => frame.freeSpin === 1);
      expect(openingSpin[0].extraFreeSpins).toBe(count);
      expect(openingSpin[0].freeRemaining).toBe(4 + count);
      expect(openingSpin.length).toBeGreaterThan(1);
      expect(openingSpin.slice(1).every((frame) => !frame.extraFreeSpins)).toBe(
        true,
      );
      expect(round.frames.at(-1)?.freeSpin).toBe(5 + count);
    },
  );

  it('bounds a round that retriggers on every free spin without a paying symbol', () => {
    const round = mawRound((max) => (max === 1000 ? 999 : 0));
    expect(round.frames.at(-1)?.freeSpin).toBe(maxFreeSpins);
    expect(round.frames.at(-1)?.freeRemaining).toBe(0);
    expect(round.total).toBe(0);
  });
});
