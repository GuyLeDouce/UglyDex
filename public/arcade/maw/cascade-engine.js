// Maw Cascade uses an original, practice-only pay table. Amounts in this
// module are hundredths of a one-credit bet until a frame is returned.
const weights = [24, 22, 20, 18, 14, 2];
export const portal = 8;
export const matchCounts = [7, 9, 11, 13];
export const pay = [
  [20, 45, 90, 200],
  [28, 60, 130, 300],
  [40, 90, 200, 500],
  [60, 140, 300, 800],
  [100, 250, 600, 1500],
];
export const bonusSpins = 5;
export const maxMultiplier = 12;
export const maxCascades = 12;
export const winCap = 4_444;

function drawTile(draw) {
  let pick = draw(100);
  for (const [id, weight] of weights.entries()) {
    if (pick < weight) return { id: id < pay.length ? id : portal };
    pick -= weight;
  }
  throw Error('Invalid Cascade draw');
}

function groups(board, mult) {
  const positions = pay.map(() => []);
  board.forEach((column, x) => {
    column.forEach(({ id }, y) => positions[id]?.push([x, y]));
  });
  return positions.flatMap((cells, id) => {
    const tier = matchCounts.findLastIndex((count) => cells.length >= count);
    return tier < 0
      ? []
      : [{ id, cells, mult, amount: (pay[id][tier] * mult) / 100 }];
  });
}

function refill(board, cleared, draw) {
  const keys = new Set(cleared.map((cell) => cell.join(',')));
  return board.map((column, x) => {
    const kept = column.filter((_, y) => !keys.has([x, y].join(',')));
    return [
      ...Array.from({ length: column.length - kept.length }, () =>
        drawTile(draw),
      ),
      ...kept,
    ];
  });
}

export function cascadeRound(draw) {
  const frames = [];
  const maxCents = winCap * 100;
  let total = 0;
  let bonusMultiplier = 1;

  function spin(freeSpin = 0) {
    let board = Array.from({ length: 5 }, () =>
      Array.from({ length: 4 }, () => drawTile(draw)),
    );
    let cleared = [];
    for (let chain = 0; chain <= maxCascades; chain++) {
      const mult = freeSpin ? bonusMultiplier : 1;
      const wins = groups(board, mult);
      const sum = wins.reduce(
        (value, win) => value + Math.round(win.amount * 100),
        0,
      );
      const amount = Math.min(sum, maxCents - total);
      total += amount;
      if (freeSpin && amount > 0)
        bonusMultiplier = Math.min(maxMultiplier, bonusMultiplier + 1);
      frames.push({
        board,
        wins,
        amount: amount / 100,
        total: total / 100,
        chain,
        cleared,
        freeSpin,
        freeRemaining: freeSpin ? bonusSpins - freeSpin : 0,
        mult,
        nextMultiplier: bonusMultiplier,
      });
      if (!wins.length || total === maxCents || chain === maxCascades) break;
      cleared = wins.flatMap(({ cells }) => cells);
      board = refill(board, cleared, draw);
    }
    return board;
  }

  const finalBaseBoard = spin();
  const feature =
    finalBaseBoard.flat().filter(({ id }) => id === portal).length >= 3;
  if (feature) {
    for (let i = 1; i <= bonusSpins && total < maxCents; i++) spin(i);
  }
  return { frames, total: total / 100, feature, capped: total >= maxCents };
}
