// Enter The Maw's original practice rules. The engine stores the total in
// hundredths of a one-credit stake. The cabinet applies the selected stake.
export const WILD = 5;
export const GOLD = 6;
export const ARROW = 7;
export const PORTAL = 8;
export const matchCounts = [7, 9, 11, 13];
export const pay = [
  [2, 6, 13, 32],
  [3, 8, 18, 46],
  [5, 12, 28, 76],
  [8, 19, 48, 120],
  [14, 34, 86, 200],
];
export const ladder = [1, 1.5, 2, 3];
export const bonusSpins = 5;
export const maxFreeSpins = 100;
export const maxBonusMultiplier = 12;
export const maxCascades = 6;
export const maxNudges = 10;
export const winCap = 4_444;
export const portalBoostPercent = 25;
export const bonusBuyMultiple = 30;
export const portalWeight = 20;
export const boostedPortalWeight = 40;
// Calibrated for approximately 115% return on standard wagers, including
// cascades, nudges and any Feeding Frenzy triggered by the paid spin.
const standardWildWeight = 21;
const featureWildWeight = 8;
const weights = [25, 22, 20, 18, 15];

export function roundCost(bet, { portalBoost = false, buyBonus = false } = {}) {
  return (
    bet *
    (buyBonus
      ? bonusBuyMultiple * 100
      : portalBoost
        ? 100 + portalBoostPercent
        : 100)
  );
}

export function secureDraw(max) {
  const sample = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return sample[0] % max;
}

function symbol(column, draw, nudge, boost, wildWeight) {
  const roll = draw(1000);
  if (column >= 1 && column <= 3 && roll < (nudge ? 38 : 15)) {
    const gold = draw(100);
    const mult =
      gold < 58 ? 1 : gold < 85 ? 2 : gold < 96 ? 3 : gold < 99 ? 5 : 10;
    return { id: GOLD, mult };
  }
  if (nudge && column === 4 && roll < 45) return { id: ARROW };
  const portalStart = 1000 - (boost ? boostedPortalWeight : portalWeight);
  if (roll >= portalStart) return { id: PORTAL };
  if (roll >= portalStart - wildWeight) return { id: WILD };
  let pick = draw(100);
  for (const [id, weight] of weights.entries()) {
    if (pick < weight) return { id };
    pick -= weight;
  }
  throw Error('Invalid Maw draw');
}

function groups(board, cascadeMult, bonusMult) {
  const positions = pay.map(() => []);
  const wilds = [];
  let goldMult = 1;
  board.forEach((column, x) => {
    column.forEach(({ id, mult }, y) => {
      if (id === WILD || id === GOLD) {
        wilds.push([x, y]);
        goldMult = Math.max(goldMult, mult ?? 1);
      } else if (id < pay.length) {
        positions[id].push([x, y]);
      }
    });
  });
  function award(id, count, mawMult = 1) {
    const tier = matchCounts.findLastIndex((size) => count >= size);
    return tier < 0
      ? 0
      : Math.round(pay[id][tier] * cascadeMult * bonusMult * mawMult);
  }
  // A wild can contribute to one payout. Give the wilds to the group
  // whose payout increases the most, using symbol order to break ties.
  let chosen = -1;
  let extra = 0;
  if (wilds.length) {
    for (const [id, cells] of positions.entries()) {
      if (!cells.length) continue;
      const gain =
        award(id, cells.length + wilds.length, goldMult) -
        award(id, cells.length);
      if (gain > extra) {
        chosen = id;
        extra = gain;
      }
    }
  }
  return positions.flatMap((positions, id) => {
    const cells = id === chosen ? [...positions, ...wilds] : positions;
    const mawMult = id === chosen ? goldMult : 1;
    const payout = award(id, cells.length, mawMult);
    return payout
      ? [
          {
            id,
            cells,
            amount: payout / 100,
            mult: cascadeMult * bonusMult * mawMult,
          },
        ]
      : [];
  });
}

function refill(board, cleared, nextSymbol) {
  const rowsByColumn = board.map(() => new Set());
  for (const [x, y] of cleared) rowsByColumn[x].add(y);
  return board.map((column, x) => [
    ...Array.from({ length: rowsByColumn[x].size }, () => nextSymbol(x)),
    ...column.filter((_, y) => !rowsByColumn[x].has(y)),
  ]);
}

function nudgeBoard(previous, nextSymbol) {
  return previous.map((column, x) =>
    column.map((_, y) => {
      const held = column[y - 1];
      return held?.id === GOLD ? held : nextSymbol(x, true);
    }),
  );
}

export function mawRound(
  draw = secureDraw,
  { portalBoost = false, buyBonus = false } = {},
) {
  const frames = [];
  const maxCents = winCap * 100;
  let total = 0;
  let bonusMultiplier = 1;
  let initialFreeSpins = buyBonus ? bonusSpins : 0;
  let totalFreeSpins = initialFreeSpins;
  let spinPortalPeak = 0;
  let feature = false;
  let nudged = false;

  function score(board, options) {
    const { freeSpin, chain, phase } = options;
    const cascadeMult = ladder[Math.min(chain, ladder.length - 1)];
    const bonusMult = freeSpin ? bonusMultiplier : 1;
    const wins = groups(board, cascadeMult, bonusMult);
    const raw = wins.reduce(
      (sum, win) => sum + Math.round(win.amount * 100),
      0,
    );
    const amount = Math.min(maxCents - total, raw);
    total += amount;
    const portals = (options.rollBoard ?? board)
      .flat()
      .filter(({ id }) => id === PORTAL).length;
    const openedPortal =
      !freeSpin && !initialFreeSpins && portals >= 3 && total < maxCents;
    const previousInitial = initialFreeSpins;
    let extraFreeSpins = 0;
    if (portals >= 3 && portals > spinPortalPeak && total < maxCents) {
      if (freeSpin) {
        // Cascades can carry Portals from earlier boards. Credit only the
        // increase above the highest qualifying count for this free spin.
        extraFreeSpins = Math.min(
          portals - spinPortalPeak,
          maxFreeSpins - totalFreeSpins,
        );
        totalFreeSpins += extraFreeSpins;
      } else {
        initialFreeSpins = bonusSpins + portals - 3;
        totalFreeSpins = initialFreeSpins;
      }
      spinPortalPeak = portals;
    }
    if (freeSpin && amount)
      bonusMultiplier = Math.min(maxBonusMultiplier, bonusMultiplier + 1);
    frames.push({
      ...options,
      board,
      wins,
      portals,
      openedPortal,
      extraFreeSpins,
      initialSpinIncrease: initialFreeSpins - previousInitial,
      amount: amount / 100,
      total: total / 100,
      cascadeMult,
      bonusMult,
      nextMultiplier: bonusMultiplier,
      freeRemaining:
        freeSpin && total < maxCents ? totalFreeSpins - freeSpin : 0,
    });
    if (phase === 'nudge') nudged = true;
    return wins;
  }

  function spin(freeSpin = 0) {
    spinPortalPeak = 0;
    const boost = portalBoost && !freeSpin;
    const wildWeight =
      portalBoost || freeSpin ? featureWildWeight : standardWildWeight;
    const nextSymbol = (column, nudge = false) =>
      symbol(column, draw, nudge, boost, wildWeight);
    const rollBoard = Array.from({ length: 5 }, (_, x) =>
      Array.from({ length: 4 }, () => nextSymbol(x)),
    );
    // Feeding Frenzy transforms one of the three inner reels on the opening
    // free spin. Mutation Wilds clear like other winning symbols after that.
    const feastReel = freeSpin === 1 ? 1 + draw(3) : null;
    let board =
      feastReel === null
        ? rollBoard
        : rollBoard.map((column, x) =>
            x === feastReel ? column.map(() => ({ id: WILD })) : column,
          );
    let cleared = [];
    for (let chain = 0; chain <= maxCascades; chain++) {
      const wins = score(board, {
        phase: chain ? 'cascade' : 'roll',
        freeSpin,
        chain,
        cleared,
        feastReel: chain ? null : feastReel,
        rollBoard: !chain && feastReel !== null ? rollBoard : null,
      });
      cleared = wins
        .flatMap(({ cells }) => cells)
        .filter(([x, y]) => board[x][y].id !== GOLD);
      if (!cleared.length || total >= maxCents || chain === maxCascades) break;
      board = refill(board, cleared, nextSymbol);
    }

    if (board.flat().filter(({ id }) => id === GOLD).length < 2) return;
    for (let nudge = 1; nudge <= maxNudges && total < maxCents; nudge++) {
      const landed = nudgeBoard(board, nextSymbol);
      const beforePortal =
        landed[4].some(({ id }) => id === ARROW) &&
        landed.some((column) => column.some(({ id }) => id === GOLD))
          ? landed
          : null;
      board = beforePortal
        ? landed.map((column) => [
            ...column.filter(({ id }) => id === GOLD),
            ...column.filter(({ id }) => id !== GOLD),
          ])
        : landed;
      score(board, { phase: 'nudge', chain: 0, nudge, freeSpin, beforePortal });
      if (!board.some((column) => column.some(({ id }) => id === GOLD))) break;
    }
  }

  if (!buyBonus) spin();
  if (initialFreeSpins && total < maxCents) {
    feature = true;
    for (let i = 1; i <= totalFreeSpins && total < maxCents; i++) spin(i);
  }
  return {
    frames,
    total: total / 100,
    feature,
    initialFreeSpins,
    boughtBonus: buyBonus,
    nudged,
    capped: total >= maxCents,
  };
}
