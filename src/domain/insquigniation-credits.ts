import { z } from 'zod';

export const quizBets = [10, 25, 50, 100] as const;
export const quizEntry = quizBets[0];
export type QuizBet = (typeof quizBets)[number];
export const quizTiming = 20;
export const quizRounds = 8;
export const quizLadder = [
  { correct: 8, award: 25 },
  { correct: 7, award: 15 },
  { correct: 6, award: 10 },
  { correct: 5, award: 5 },
  { correct: 0, award: 0 },
] as const;
export const quizMaxAward = quizLadder[0].award;
export function quizPayout(bet: QuizBet, correct: number) {
  const baseAward =
    quizLadder.find((row) => correct >= row.correct)?.award ?? 0;
  return (baseAward * bet) / quizEntry;
}

export const quizCreditCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    id: z.uuid(),
    revision: z.number().int().nonnegative(),
    bet: z.literal(quizBets).default(quizEntry),
  }),
  z.strictObject({
    action: z.literal('answer'),
    id: z.uuid(),
    index: z
      .number()
      .int()
      .min(0)
      .max(quizRounds - 1),
    option: z.number().int().min(0).max(3).nullable(),
  }),
  z.strictObject({
    action: z.literal('next'),
    id: z.uuid(),
    index: z
      .number()
      .int()
      .min(0)
      .max(quizRounds - 2),
  }),
  z.strictObject({ action: z.literal('leave'), id: z.uuid() }),
]);

export type QuizCreditCommand = z.infer<typeof quizCreditCommand>;
export type QuizCreditView = {
  serverTime: number;
  balanceUnits: number;
  revision: number;
  canStart: boolean;
  availableBets: QuizBet[];
  run: null | {
    id: string;
    index: number;
    correct: number;
    streak: number;
    phase: 'question' | 'feedback' | 'result';
    question: { prompt: string; options: string[]; category: string } | null;
    deadline: number | null;
    feedback: {
      correct: boolean;
      correctOption: number;
      selected: number | null;
    } | null;
    bet: QuizBet;
    award: number;
    left: boolean;
  };
};
