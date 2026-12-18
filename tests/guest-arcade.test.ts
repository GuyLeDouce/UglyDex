import { expect, it, vi } from 'vitest';
import { guestHigher, guestHunt, guestQuiz } from '@/client/guest-arcade';
import { defaultSettings } from '@/domain/arcade-minefield';
import { defaultHigherSettings } from '@/domain/arcade-higher';
import { quizRounds } from '@/domain/insquigniation-credits';

it('plays a complete interview locally and drops it on a fresh visit', async () => {
  const game = guestQuiz(),
    id = crypto.randomUUID();
  let view = await game.play({ action: 'start', bet: 10, revision: 0, id });
  const seen = new Set<string>();
  for (let index = 0; index < quizRounds; index++) {
    if (index) view = await game.play({ action: 'next', index: index - 1, id });
    seen.add(view.run!.question!.prompt);
    view = await game.play({ action: 'answer', id, index, option: null });
  }
  expect(seen.size).toBe(quizRounds);
  expect(view.run?.phase).toBe('result');
  expect(view.balanceUnits).toBe(99000);
  expect(await guestQuiz().play()).toMatchObject({
    balanceUnits: 100000,
    run: null,
  });
});

it('keeps guest deals, portal payouts and score history off the network', async () => {
  const sent = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(Error('offline'));
  try {
    const id = crypto.randomUUID();
    const start = {
      action: 'start',
      id,
      mode: 'practice',
      entry: 10,
      revision: 0,
    } as const;
    const cards = [10, 30, 60].map((points, i) => ({
      name: 'Example',
      points,
      og: false,
      species: null,
      rarity: 'common' as const,
      legendary: false,
      tokenId: i + 1,
      traits: {},
    }));
    const game = guestHigher(cards, defaultHigherSettings);
    const first = await game.play(start);
    expect(first.round?.current.points).toBe(30);
    const move = await game.play({
      action: 'predict',
      id,
      step: 0,
      direction: 'higher',
    });
    expect(move.round?.current.points).not.toBe(30);
    expect(move.round?.history[0].hash).toEqual(first.round?.commitment);
    expect(move.history).toEqual([]);
    const hunt = guestHunt(
      { common: [1], uncommon: [2], rare: [3], epic: [4], legendary: [5] },
      defaultSettings,
    );
    await hunt.play({ ...start, hazards: 3 });
    let result = await hunt.play({ action: 'dig', index: 0, id, step: 0 });
    if (result.round?.status === 'ACTIVE')
      result = await hunt.play({ action: 'cashout', id, step: 1 });
    expect(result.balance).toBe(990 + result.round!.award);
    expect(result.round?.proof?.hazards.length).toBe(3);
    expect(result.history).toEqual([]);
    expect(sent).not.toHaveBeenCalled();
  } finally {
    sent.mockRestore();
  }
});
