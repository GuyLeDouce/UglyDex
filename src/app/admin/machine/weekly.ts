import type { Player, Result } from './demo';

export type WeekScore = {
  includesCharmOnly?: boolean;
  shared?: boolean;
  week: number;
  paid: number;
  free: number;
  won: number;
  spent: number;
  symbols: number;
  stars: number;
  unlocked: number;
  partial: boolean;
};

function add(score: WeekScore, row: Result) {
  const b = row.bundle;
  if (!b || row.week !== score.week) return;
  if (row.cost) score.paid++;
  else score.free++;
  score.won += b.value;
  score.spent += row.cost;
  score.symbols += b.count;
  score.stars += b.tickets;
  score.unlocked += b.spins;
}

// V4.11 tabs have no counter. Seed once from receipts before the next
// history eviction. Never describe a truncated legacy ledger as a full week.
export function scoreFor(p: Player, week: number): WeekScore {
  const previous = p.score?.week === week ? p.score : undefined;
  if (previous?.includesCharmOnly) return previous;
  const truncated = p.history.length >= 100 && p.history.at(-1)?.week === week;
  // Existing Collector totals may outlive the receipts. Only backfill
  // $CHARM ONLY on these tabs and preserve the share reward flag.
  if (previous) {
    const combined = {
      ...previous,
      includesCharmOnly: true,
      partial: previous.partial || truncated,
    };
    for (const row of p.history) if (row.mode === 1) add(combined, row);
    return combined;
  }
  const score = {
    includesCharmOnly: true,
    week,
    paid: 0,
    free: 0,
    won: 0,
    spent: 0,
    symbols: 0,
    stars: 0,
    unlocked: 0,
    partial: truncated,
  };
  for (const row of p.history) add(score, row);
  return score;
}

export function trackReceipt(p: Player, row: Result, week: number) {
  p.score = scoreFor(p, week);
  add(p.score, row);
}

export function collectorComplete(p: Player) {
  return (
    p.used >= p.limit &&
    !p.weeklyFree &&
    !p.weeklyExtra &&
    !p.bonus[0] &&
    !p.tierSpins.some(Boolean)
  );
}

export function shareText(s: WeekScore) {
  const n = (i: number) => i.toLocaleString('en-US');
  return [
    'I survived the Malformed Machine 👀',
    'Week ' +
      s.week +
      ' • ' +
      (s.partial ? 'Recorded spins' : 'All modes') +
      ' • Simulated',
    n(s.won) + ' $CHARM won (' + n(s.won - s.spent) + ' net)',
    n(s.symbols) +
      ' SQUIG symbol' +
      (s.symbols === 1 ? '' : 's') +
      ' • ' +
      n(s.stars) +
      ' FREE symbol' +
      (s.stars === 1 ? '' : 's') +
      ' • ' +
      n(s.unlocked) +
      ' free spins unlocked',
    'UglyDex • @SquigsNFT',
  ].join('\n');
}

export function creditShare(p: Player, week: number) {
  const score = scoreFor(p, week);
  if (score.shared || !collectorComplete(p)) return false;
  p.score = { ...score, shared: true };
  p.bonus[0]++;
  return true;
}

export function tweetOutcome(s: WeekScore) {
  if (s.partial) return 'partial';
  if (!s.spent) return 'free';
  if (s.won >= 2 * s.spent) return 'big';
  if (s.won > s.spent) return 'ahead';
  if (s.won === s.spent) return 'even';
  if (2 * s.won <= s.spent) return 'wrecked';
  return 'down';
}

const drafts = {
  big: [
    'My three-eyed little freak earns $CHARM just sitting in my wallet. I fed some to the Malformed Machine and got at least double back.\n\nHe’s in charge of the household now. 😂',
    'Hold a Squig. Earn $CHARM. Turn the crank on the Malformed Machine.\n\nI won big and now my JPEG wants a raise. 😂',
    'I put the $CHARM my Squig earns into the Malformed Machine.\n\nSomebody check on that machine. I just took its lunch money. 😂',
  ],
  ahead: [
    'My Squig earns $CHARM for sitting in my wallet. I took some to the Malformed Machine and came out ahead.\n\nApparently this is what responsible NFT ownership looks like. 😂',
    'Held a Squig, earned $CHARM and spun the Malformed Machine.\n\nI finished up, so naturally I’ll be referring to this as a skill from now on. 😂',
    'My Squig earned the $CHARM. I turned the crank on the Malformed Machine.\n\nWe came out ahead and I’m taking full credit. 😂',
  ],
  even: [
    'My Squig earns $CHARM just sitting there. I spun the Malformed Machine and ended up with exactly what I started with.\n\nHe’s asked me to try sitting there too. 😂',
    'Took my Squig’s hard-earned $CHARM to the Malformed Machine.\n\nIt counted it, put it in little balls and handed it all back. 😂',
    'Hold Squig. Earn $CHARM. Feed it to the Malformed Machine. Get the exact same amount back.\n\nI’ve invented a very loud wallet. 😂',
  ],
  down: [
    'My Squig earns $CHARM while I sleep. I gave some of it back to the Malformed Machine.\n\nHe’s suggesting longer naps. 😂',
    'Holding a Squig earns me $CHARM. Turning the crank on the Malformed Machine cost me a little of it.\n\nI’m filing that under entertainment. 😂',
    'My Squig earned the $CHARM. I spun the Malformed Machine and came up short.\n\nHe’s got three eyes and somehow I’m getting side-eye from all of them. 😂',
  ],
  wrecked: [
    'My Squig earns $CHARM just for sitting in my wallet. I fed it to the Malformed Machine and got absolutely wrecked.\n\nHe’s looking for a new holder. 😂',
    'My Squig spent all week earning $CHARM. I spent a few minutes at the Malformed Machine.\n\nWe’re no longer on speaking terms. He doesn’t even have a mouth. 😂',
    'Hold Squig. Earn $CHARM. Spin the Malformed Machine. Get my ass handed to me.\n\nWhich one of you taught my JPEG how to list ME for sale? 😂',
  ],
  free: [
    'Holding a Squig gets me free spins on the Malformed Machine.\n\nMy JPEG has an arcade allowance and apparently I’m allowed to use it. 😂',
    'My Squig got me free turns on the Malformed Machine.\n\nI brought the highly specialized skill of turning a handle. 😂',
    'I hold a Squig, it gets me free spins on the Malformed Machine.\n\nFinally, a hobby my JPEG pays for. 😂',
  ],
  partial: [
    'My Squig earns $CHARM. I turn the crank on the Malformed Machine.\n\nHere’s the part of the story we have receipts for. 😂',
    'Holding a Squig got me into the Malformed Machine.\n\nA few spins from the archives of my questionable decisions. 😂',
    'My Squig gets me weekly spins on the Malformed Machine.\n\nHere’s a little of what happens when you leave me unsupervised. 😂',
  ],
};

export function tweetText(s: WeekScore, profile: number, offset = 0) {
  const choices = drafts[tweetOutcome(s)];
  const index = (s.week - 1 + profile + offset) % choices.length;
  return choices[index] + '\n\n@SquigsNFT · UglyDex · Simulated';
}

// Standalone examples only. Never read or update a collector's ledger.
const examples = [
  ['Big win', [12500, 35000, 150000]],
  ['Profit', [5250, 5950, 8750]],
  ['Break even', [5000, 5000, 5000]],
  ['Small loss', [4800, 4250, 3500]],
  ['Wrecked', [2200, 1350, 600]],
  ['Free spins only', [450, 750, 1500]],
  ['Recorded spins', [1250, 4500, 10500]],
] as const;

export const tweetGallery = examples.flatMap(([label, payouts]) =>
  payouts.map((won, i) => {
    const freeOnly = label === 'Free spins only';
    const score: WeekScore = {
      week: 1,
      spent: freeOnly ? 0 : 5000,
      won,
      paid: freeOnly ? 0 : 1,
      free: 3 + i,
      symbols: i,
      stars: 2 - i,
      unlocked: 0,
      partial: label === 'Recorded spins',
    };
    return { label, score, draft: tweetText(score, 0, i) };
  }),
);
