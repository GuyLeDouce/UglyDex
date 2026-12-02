import type { PracticeDto, PracticeQuestion } from './arcade-contract';

export type InterviewPhase =
  | 'loading'
  | 'unavailable'
  | 'idle'
  | 'question'
  | 'feedback'
  | 'ended';

export function interviewPhase(data: PracticeDto): InterviewPhase {
  if (!data.run) return 'idle';
  if (data.feedback) return 'feedback';
  if (data.final || data.run.status !== 'active') return 'ended';
  return data.run.question ? 'question' : 'feedback';
}

export function interviewClock(question: PracticeQuestion, now: number) {
  if (!question.expiresAt || !question.timerSeconds) return null;
  const end = Date.parse(question.expiresAt);
  const remaining = Math.max(0, end - now);
  const start = question.startedAt
    ? Date.parse(question.startedAt)
    : end - question.timerSeconds * 1000;
  const decay = start + (question.rewardGraceSeconds ?? 0) * 1000;
  const reward =
    remaining === 0
      ? 0
      : now <= decay
        ? question.rewardPoints
        : Math.max(
            1,
            Math.floor(
              question.rewardPoints * (remaining / Math.max(1, end - decay)),
            ),
          );
  return {
    seconds: Math.ceil(remaining / 1000),
    percent: Math.min(100, (remaining / (question.timerSeconds * 1000)) * 100),
    points: question.rewardPoints === 0 ? 0 : reward,
    // The existing server uses a strict greater-than deadline comparison.
    expired: now > end + 250,
  };
}
