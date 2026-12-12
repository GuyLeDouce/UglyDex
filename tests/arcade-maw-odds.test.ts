import { describe, expect, it } from 'vitest';
import { mawRound, WILD } from '../public/arcade/maw/engine.js';

describe('Enter the Maw wild odds', () => {
  const draw = (max: number) => (max === 1000 ? 951 : 0);

  it('awards a Mutation Wild at a newly eligible standard roll', () => {
    expect(mawRound(draw).frames[0].board[0][0].id).toBe(WILD);
  });

  it('keeps that roll outside the wild range for Portal Boost and Feeding Frenzy', () => {
    const boosted = mawRound(draw, { portalBoost: true });
    const frenzy = mawRound(draw, { buyBonus: true });

    expect(boosted.frames[0].board[0][0].id).toBe(0);
    expect(frenzy.frames[0].rollBoard?.[0][0].id).toBe(0);
  });
});
