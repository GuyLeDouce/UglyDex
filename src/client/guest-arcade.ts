// Cabinet-local Practice only. No storage, transport, or conversion into ranked rounds.
import {
  higherDeck,
  higherDirections,
  higherDraw,
  higherOffer,
  higherProof,
  initialHigherFactor,
  type HigherCard,
  type HigherView,
  type HigherCommand,
  type HigherRoundView,
  type HigherSettings,
} from '@/domain/arcade-higher';
import {
  boardMessage,
  minefieldPayout,
  minefieldRewardTier,
  minefieldRewards,
  minefieldSize,
  type MinefieldCommand,
  type MinefieldView,
  type MinefieldProof,
  type MinefieldSettings,
} from '@/domain/arcade-minefield';
import {
  quizBets,
  quizTiming,
  quizRounds,
  quizPayout,
  type QuizCreditCommand,
  type QuizCreditView,
} from '@/domain/insquigniation-credits';

function draw(size: number) {
  return Math.floor(Math.random() * size);
}
function pick<T>(items: T[]) {
  return items[draw(items.length)];
}
function shuffle<T>(array: T[]) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}
async function digest(message: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(message),
  );
  return Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}
function refill(balance: number) {
  return balance < 10 ? 1000 : balance;
}

export function guestHigher(cards: HigherCard[], settings: HigherSettings) {
  const deck = higherDeck(cards);
  const initial: HigherView = {
    settings,
    balance: 1000,
    revision: 0,
    blocked: null,
    round: null,
    history: [],
    archive: {
      count: 0,
      total: cards.length,
      covered: 0,
      legendary: 0,
      species: [],
      rarities: [],
      cards: [],
    },
    stats: {
      rounds: 0,
      attempts: 0,
      correct: 0,
      streak: 0,
      multiplier: 0,
      entered: 0,
      paid: 0,
    },
  };
  let view = initial,
    factor = initialHigherFactor(settings.targetBps),
    next: HigherCard,
    nonce: string;
  async function deal(r: HigherRoundView) {
    const { lower, higher } = deck.groups.get(r.current.points)!;
    const total = lower + higher;
    if (!lower || !higher || r.step >= r.limit) {
      r.status = 'LIMIT';
      return;
    }
    r.options = higherDirections.map((direction) => {
      const eligible = direction === 'higher' ? higher : lower;
      const offer = higherOffer(factor, BigInt(r.entry * 8), eligible, total);
      const gross = Number(offer.award) / 8;
      const allowed = gross <= settings.payoutLimit;
      return {
        direction,
        probability: eligible / total,
        gross: allowed ? gross : null,
        multiplier: allowed ? gross / r.entry : null,
      };
    });
    if (r.options.every((o) => o.gross === null)) {
      r.status = 'LIMIT';
      return;
    }
    next = higherDraw(deck, lower, higher, draw(total));
    nonce = crypto.randomUUID();
    r.commitment = await digest(
      higherProof(r.id, r.deck, r.step, r.current.tokenId, next.tokenId, nonce),
    );
  }
  return {
    initial,
    async play(c?: HigherCommand) {
      if (!c) return view;
      let r = structuredClone(view.round),
        balance = view.balance;
      if (c.action === 'start') {
        const current = pick(
          deck.sorted.filter(
            (s) =>
              s.points > deck.sorted[0].points &&
              s.points < deck.sorted.at(-1)!.points,
          ),
        );
        balance -= c.entry;
        factor = initialHigherFactor(settings.targetBps);
        r = {
          id: c.id,
          deck: 'guest',
          status: 'ACTIVE',
          entry: c.entry,
          targetBps: settings.targetBps,
          limit: settings.predictions,
          correct: 0,
          gross: 0,
          award: 0,
          step: 0,
          initial: current,
          current,
          commitment: null,
          history: [],
          options: [],
          createdAt: new Date().toISOString(),
        };
        await deal(r);
      } else if (r?.status === 'ACTIVE' && r.id === c.id && r.step === c.step) {
        if (c.action === 'predict') {
          const previous = r.current,
            counts = deck.groups.get(previous.points)!;
          const eligible = counts[c.direction],
            total = counts.lower + counts.higher;
          const offer = higherOffer(
            factor,
            BigInt(r.entry * 8),
            eligible,
            total,
          );
          const correct =
            next.points > previous.points === (c.direction === 'higher');
          r.history.push({
            from: previous.tokenId,
            to: next.tokenId,
            nonce,
            hash: r.commitment!,
            chosen: c.direction,
            correct,
            eligible,
            total,
            potentialUnits: String(offer.award),
            previous,
            revealed: next,
          });
          r.current = next;
          r.step++;
          if (correct) {
            r.correct++;
            r.gross = Number(offer.award) / 8;
            factor = offer;
            await deal(r);
          } else r.status = 'LOST';
        } else r.status = c.action === 'collect' ? 'COLLECTED' : 'LEFT';
      } else return view;
      if (r.status !== 'ACTIVE') {
        r.award = ['LIMIT', 'COLLECTED'].includes(r.status) ? r.gross : 0;
        r.gross = r.award;
        r.options = [];
        r.commitment = null;
        balance = refill(balance + r.award);
      }
      return (view = {
        ...view,
        balance,
        round: r,
        revision: view.revision + 1,
      });
    },
  };
}

export type GuestPool = Record<keyof typeof minefieldRewards, number[]>;
export function guestHunt(pool: GuestPool, settings: MinefieldSettings) {
  const initial: MinefieldView = {
    settings,
    available: true,
    balance: 1000,
    revision: 0,
    remainingEntry: settings.entryLimit,
    blocked: null,
    round: null,
    history: [],
    stats: {
      played: 0,
      escapes: 0,
      hits: 0,
      bestMultiplier: 0,
      mostSafe: 0,
      entered: 0,
      returned: 0,
    },
  };
  let view = initial,
    board: MinefieldProof;
  return {
    initial,
    async play(c?: MinefieldCommand) {
      if (!c) return view;
      let r = structuredClone(view.round),
        balance = view.balance;
      if (c.action === 'start') {
        const tiles = shuffle(
          Array.from({ length: minefieldSize }, (_, i) => i),
        );
        const hazards = tiles.slice(0, c.hazards).sort((a, b) => a - b);
        const squigs = tiles.slice(c.hazards).map((index) => {
          const tier = minefieldRewardTier(draw(100));
          return { index, tier, tokenId: pick(pool[tier]) };
        });
        const nonce = crypto.randomUUID();
        board = { hazards, squigs, nonce };
        balance -= c.entry;
        r = {
          id: c.id,
          mode: 'practice',
          status: 'ACTIVE',
          entry: c.entry,
          hazards: c.hazards,
          targetBps: settings.targetBps,
          opened: [],
          commitment: await digest(boardMessage(c.id, nonce, hazards, squigs)),
          proof: null,
          discoveries: [],
          rarity: true,
          payout: 0,
          next: null,
          award: 0,
          startedAt: new Date().toISOString(),
        };
      } else if (
        r?.status === 'ACTIVE' &&
        r.id === c.id &&
        r.opened.length === c.step
      ) {
        if (c.action === 'dig') {
          r.opened.push(c.index);
          const tile = board.squigs!.find((s) => s.index === c.index);
          if (!tile) r.status = 'HAZARD';
          else {
            const adjustment = r.discoveries.reduce(
              (n, s) => n + minefieldRewards[s.tier].adjustment,
              minefieldRewards[tile.tier].adjustment,
            );
            const payout =
              Number(
                minefieldPayout(
                  BigInt(r.entry * 8),
                  r.hazards,
                  r.opened.length,
                  r.targetBps,
                  adjustment,
                ),
              ) / 8;
            r.discoveries.push({ ...tile, added: payout - r.payout });
            r.payout = payout;
            if (r.opened.length === minefieldSize - r.hazards)
              r.status = 'CLEARED';
          }
        } else r.status = c.action === 'cashout' ? 'CASHED_OUT' : 'LEFT';
      } else return view;
      if (r.status !== 'ACTIVE') {
        r.proof = board;
        r.award = ['CASHED_OUT', 'CLEARED'].includes(r.status) ? r.payout : 0;
        r.payout = r.award;
        balance = refill(balance + r.award);
      }
      return (view = {
        ...view,
        balance,
        round: r,
        revision: view.revision + 1,
      });
    },
  };
}

// Separate guest bank so ranked quiz answers never ship to browsers.
const trivia = [
  [
    'Which game features Feeding Frenzy?',
    'Enter the Maw',
    'Higher or Uglier',
    'Squig Portal Hunt',
    'InSquigniation',
  ],
  [
    'What currency powers the Ugly Arcade cashier?',
    '$CHARM',
    '$UGLY',
    '$SQUIG',
    '$MAW',
  ],
  [
    'What do the cards in Higher or Uglier compare?',
    'Ugly Points',
    'Token IDs',
    'Sale prices',
    'Wallet ages',
  ],
  ['How many portals are on a full Portal Hunt board?', '25', '16', '20', '36'],
  [
    'What day do weekly Arcade standings reset?',
    'Sunday',
    'Friday',
    'Monday',
    'Saturday',
  ],
  [
    'How many Squigs were in the original collection?',
    '4,444',
    '444',
    '10,000',
    '2,222',
  ],
  [
    'Who asks the questions in InSquigniation?',
    'InSquignito',
    'The Maw',
    'The Watcher',
    'The Mysterious One',
  ],
  [
    'Which network is home to Squigs Reloaded?',
    'Ethereum',
    'Solana',
    'Bitcoin',
    'Polygon',
  ],
  [
    'Which game lets you reveal portals one at a time?',
    'Squig Portal Hunt',
    'Enter the Maw',
    'Higher or Uglier',
    'InSquigniation',
  ],
  [
    'Who should you avoid in Squig Portal Hunt?',
    'The Mysterious One',
    'InSquignito',
    'The Cashier',
    'The Watcher',
  ],
  [
    'Which team created Squigs?',
    'Ugly Labs',
    'Portal Works',
    'Arcade Labs',
    'The Squig Squad',
  ],
  [
    'What time do weekly standings reset in Eastern time?',
    '8 PM',
    'Midnight',
    'Noon',
    '6 PM',
  ],
  [
    'What happens when two players tie for first?',
    'They split the prize',
    'The first score wins',
    'The last score wins',
    'Nobody wins',
  ],
  ['How many questions are in a full interview?', '8', '10', '12', '15'],
  [
    'What is the name of the Squigs field guide?',
    'UglyDex',
    'Squig Maps',
    'The Maw',
    'Ugly Atlas',
  ],
  [
    'Which service signs you into ranked Practice without a wallet?',
    'Discord',
    'Steam',
    'Reddit',
    'Twitch',
  ],
];
export function guestQuiz() {
  const initial: QuizCreditView = {
    serverTime: 0,
    balanceUnits: 100000,
    revision: 0,
    canStart: true,
    availableBets: [...quizBets],
    run: null,
  };
  let view = initial,
    questions: string[][] = [];
  return {
    initial,
    async play(c?: QuizCreditCommand) {
      if (!c) return view;
      const now = Date.now();
      let r = structuredClone(view.run),
        balance = view.balanceUnits;
      if (c.action === 'start') {
        questions = shuffle([...trivia]);
        balance -= c.bet * 100;
        r = {
          id: c.id,
          index: 0,
          correct: 0,
          streak: 0,
          phase: 'question',
          question: null,
          deadline: null,
          feedback: null,
          bet: c.bet,
          award: 0,
          left: false,
        };
      } else if (r && c.id === r.id) {
        if (c.action === 'leave') {
          r.left = true;
          r.phase = 'result';
        } else if (c.action === 'answer') {
          const correctOption = r.question!.options.indexOf(
            questions[r.index][1],
          );
          const selected = now > r.deadline! ? null : c.option;
          const correct = selected === correctOption;
          r.correct += Number(correct);
          r.streak = correct ? r.streak + 1 : 0;
          r.feedback = { correct, correctOption, selected };
          r.phase = r.index === quizRounds - 1 ? 'result' : 'feedback';
          r.deadline = null;
        } else {
          r.index++;
          r.phase = 'question';
        }
      } else return view;
      if (r.phase === 'question') {
        const [prompt, ...options] = questions[r.index];
        r.question = {
          prompt,
          options: shuffle(options),
          category: 'Ugly Labs',
        };
        r.feedback = null;
        r.deadline = now + quizTiming * 1000;
      } else if (r.phase === 'result') {
        r.award = r.left ? 0 : quizPayout(r.bet, r.correct);
        balance = refill((balance + r.award * 100) / 100) * 100;
      }
      return (view = {
        ...view,
        serverTime: now,
        revision: view.revision + 1,
        balanceUnits: balance,
        run: r,
        canStart: r.phase === 'result',
        availableBets: quizBets.filter((b) => b * 100 <= balance),
      });
    },
  };
}
