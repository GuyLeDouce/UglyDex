import { describe, expect, it } from 'vitest';
import { interviewClock, interviewPhase } from '@/domain/insquigniation-view';
import type { PracticeDto, PracticeQuestion } from '@/domain/arcade-contract';

const start = Date.parse('2026-12-02T12:00:00Z');
const question: PracticeQuestion = {
  id: 'q1',
  tier: 1,
  tierLabel: 'Easy',
  progressNumber: 1,
  interviewLength: 15,
  category: 'Squigs',
  imageKey: 'tierEasy',
  prompt: 'Question',
  options: [{ id: 'a', text: 'Answer' }],
  rewardPoints: 100,
  rewardGraceSeconds: 5,
  timerSeconds: 15,
  startedAt: new Date(start).toISOString(),
  expiresAt: new Date(start + 15000).toISOString(),
  flavorText: '',
};
const run = {
  runId: '11111111-1111-1111-1111-111111111111',
  status: 'active',
  currentIndex: 1,
  interviewLength: 15,
  dignityStart: 2,
  dignityRemaining: 1,
  correctCount: 1,
  wrongCount: 0,
  score: 100,
  finalScore: 0,
  rankTitle: '',
  resultType: '',
  question: null,
};
const base: PracticeDto = {
  practice: true,
  nonRedeemable: true,
  label: 'Practice only',
  run,
};

describe('interview checkpoint recovery', () => {
  it('shows an idle menu when the server has no active run', () => {
    expect(interviewPhase({ ...base, run: null })).toBe('idle');
  });
  it('can continue from an answered checkpoint without feedback text', () => {
    expect(interviewPhase({ ...base, cashoutAvailable: true })).toBe(
      'feedback',
    );
    expect(interviewPhase({ ...base, nextAction: 'continue' })).toBe(
      'feedback',
    );
  });
  it('restores an active question', () => {
    expect(interviewPhase({ ...base, run: { ...run, question } })).toBe(
      'question',
    );
  });
  it('shows a terminal result without requiring a question', () => {
    expect(
      interviewPhase({
        ...base,
        final: true,
        run: { ...run, status: 'abandoned' },
      }),
    ).toBe('ended');
  });
  it('shows final answer feedback before the stamped file', () => {
    expect(
      interviewPhase({
        ...base,
        final: true,
        run: { ...run, status: 'out_of_dignity' },
        feedback: {
          wasCorrect: false,
          timedOut: false,
          roast: 'Incorrect',
          explanation: 'Try again',
          correctOptionId: 'a',
          correctAnswerText: 'Answer',
          pointsAdded: 0,
          dignityLost: 1,
        },
      }),
    ).toBe('feedback');
  });
});

describe('authoritative deadline display', () => {
  it('preserves the full reward during the server grace window', () => {
    expect(interviewClock(question, start + 3000)).toMatchObject({
      seconds: 12,
      percent: 80,
      points: 100,
      expired: false,
    });
  });
  it('shows the decaying score after the grace window', () => {
    expect(interviewClock(question, start + 10000)?.points).toBe(50);
  });
  it('does not submit at the exact strict deadline', () => {
    expect(interviewClock(question, start + 15000)).toMatchObject({
      seconds: 0,
      points: 0,
      expired: false,
    });
    expect(interviewClock(question, start + 15251)?.expired).toBe(true);
  });
  it('handles disabled timers and zero-value questions', () => {
    expect(
      interviewClock({ ...question, timerSeconds: null }, start),
    ).toBeNull();
    expect(
      interviewClock({ ...question, rewardPoints: 0 }, start + 10000)?.points,
    ).toBe(0);
  });
});
