import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Versioned UglyDex -> Arcade service contract. See docs/arcade/contract.md. */
export const ARCADE_CONTRACT_VERSION = 1;
export const ARCADE_ISSUER = 'uglydex';
export const ARCADE_TOKEN_MAX_TTL_SECONDS = 60;
export const ARCADE_RESPONSE_LIMIT = 256 * 1024;
export const ARCADE_REQUEST_LIMIT = 4096;

/** Explicit method/path allowlist. Nothing outside this table is ever called. */
export const arcadeOperations = {
  status: { method: 'GET', path: '/internal/uglydex/v1/status' },
  insquigniationSummary: {
    method: 'GET',
    path: '/internal/uglydex/v1/insquigniation/summary',
  },
  mawPracticeSpin: {
    method: 'POST',
    path: '/internal/uglydex/v1/maw/practice/spin',
  },
  walletStatus: { method: 'GET', path: '/internal/uglydex/v1/wallet' },
  // v1 extension: native InSquigniation practice (non-value, isolated storage).
  insquigniationPracticeActive: {
    method: 'GET',
    path: '/internal/uglydex/v1/insquigniation/practice/active',
  },
  insquigniationPracticeStart: {
    method: 'POST',
    path: '/internal/uglydex/v1/insquigniation/practice/start',
  },
  insquigniationPracticeChoice: {
    method: 'POST',
    path: '/internal/uglydex/v1/insquigniation/practice/choice',
  },
  insquigniationPracticeAdvance: {
    method: 'POST',
    path: '/internal/uglydex/v1/insquigniation/practice/advance',
  },
} as const;
export type ArcadeOperation = keyof typeof arcadeOperations;

export type ArcadeClaims = {
  v: number;
  iss: string;
  aud: string;
  kid: string;
  /** UglyDex collector UUID, server generated. */
  sub: string;
  /** Authenticated Discord snowflake of the admin, server generated. */
  dsc: string;
  adm: true;
  iat: number;
  exp: number;
  /** Unique nonce; the Arcade service must reject a repeat until exp. */
  jti: string;
  op: string;
  m: string;
  p: string;
  /** sha256 hex of the exact request body ('' hash of empty string for none). */
  bh: string;
};

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export const bodyHash = (body: string) =>
  createHash('sha256').update(body).digest('hex');

export function signArcadeToken(claims: ArcadeClaims, secret: string) {
  const payload = b64(JSON.stringify(claims));
  const sig = createHmac('sha256', secret)
    .update('v1.' + payload)
    .digest('base64url');
  return `v1.${payload}.${sig}`;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

/** Reference verification (also used by tests and the Arcade service spec). */
export function verifyArcadeToken(
  token: string,
  secret: string,
  expect: {
    aud: string;
    kid: string;
    method: string;
    path: string;
    body: string;
    now?: number;
  },
): ArcadeClaims | null {
  if (!isStr(token) || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const want = createHmac('sha256', secret)
    .update('v1.' + parts[1])
    .digest();
  const got = Buffer.from(parts[2], 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  const now = Math.floor((expect.now ?? Date.now()) / 1000);
  // Exact operation: claimed op name must exist and own this exact method+path.
  const def = isStr(c.op)
    ? (arcadeOperations as Record<string, { method: string; path: string }>)[
        c.op
      ]
    : undefined;
  if (
    !def ||
    !Object.hasOwn(arcadeOperations, c.op as string) ||
    c.m !== def.method ||
    c.p !== def.path ||
    c.m !== expect.method ||
    c.p !== expect.path ||
    c.v !== ARCADE_CONTRACT_VERSION ||
    c.iss !== ARCADE_ISSUER ||
    c.aud !== expect.aud ||
    c.kid !== expect.kid ||
    c.adm !== true ||
    !isStr(c.sub) ||
    !uuid.test(c.sub) ||
    !isStr(c.dsc) ||
    !/^\d{17,20}$/.test(c.dsc) ||
    !isStr(c.jti) ||
    !/^[0-9a-f]{32}$/.test(c.jti) ||
    !isStr(c.bh) ||
    c.bh !== bodyHash(expect.body) ||
    !isInt(c.iat) ||
    !isInt(c.exp) ||
    c.exp <= c.iat ||
    c.exp - c.iat > ARCADE_TOKEN_MAX_TTL_SECONDS ||
    c.iat > now + 5 ||
    c.exp <= now
  )
    return null;
  return c as unknown as ArcadeClaims;
}

/** Strict validation of the only client-supplied input forwarded (practice spin). */
export function parsePracticeSpin(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const allowed = new Set(['bet', 'portalOnly', 'state']);
  if (Object.keys(o).some((k) => !allowed.has(k))) return null;
  const bet = o.bet === undefined ? 25 : o.bet;
  if (
    !Number.isSafeInteger(bet) ||
    (bet as number) < 5 ||
    (bet as number) > 1000
  )
    return null;
  if (o.portalOnly !== undefined && typeof o.portalOnly !== 'boolean')
    return null;
  const out: Record<string, unknown> = { bet, practice: true };
  if (o.portalOnly) out.portalOnly = true;
  if (o.state !== undefined) {
    if (!o.state || typeof o.state !== 'object' || Array.isArray(o.state))
      return null;
    if (JSON.stringify(o.state).length > 1024) return null;
    out.state = o.state;
  }
  return out;
}

// ---- InSquigniation native practice (v1 extension) ----
const idPattern = /^[A-Za-z0-9_.:-]{1,64}$/;
const optionPattern = /^[A-Za-z0-9_-]{1,16}$/;
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k));
const record = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

/** Start takes `{}` only. Identity, mode, score and wallet are never accepted. */
export function parsePracticeStart(input: unknown) {
  const o = record(input);
  return o && Object.keys(o).length === 0 ? {} : null;
}
export function parsePracticeChoice(input: unknown) {
  const o = record(input);
  if (!o || !onlyKeys(o, ['runId', 'questionId', 'selectedOptionId']))
    return null;
  if (!isStr(o.runId) || !uuid.test(o.runId)) return null;
  if (!isStr(o.questionId) || !idPattern.test(o.questionId)) return null;
  const sel = o.selectedOptionId;
  if (sel !== null && (!isStr(sel) || !optionPattern.test(sel))) return null;
  return { runId: o.runId, questionId: o.questionId, selectedOptionId: sel };
}
export function parsePracticeAdvance(input: unknown) {
  const o = record(input);
  if (!o || !onlyKeys(o, ['runId', 'action'])) return null;
  if (!isStr(o.runId) || !uuid.test(o.runId)) return null;
  if (
    o.action !== 'continue' &&
    o.action !== 'cashout' &&
    o.action !== 'abandon'
  )
    return null;
  return { runId: o.runId, action: o.action };
}

const imageKeys = new Set([
  'tierEasy',
  'tierCertified',
  'tierDeep',
  'tierInternal',
  'tierImpossible',
]);
const text = (v: unknown, max: number) =>
  isStr(v) && v.length <= max ? v : null;
const num = (v: unknown, max = 1e9) =>
  isInt(v) && v >= 0 && v <= max ? (v as number) : null;

export type PracticeQuestion = {
  id: string;
  tier: number;
  tierLabel: string;
  progressNumber: number;
  interviewLength: number;
  category: string;
  imageKey: string;
  prompt: string;
  options: { id: string; text: string }[];
  rewardPoints: number;
  rewardGraceSeconds?: number;
  timerSeconds: number | null;
  startedAt: string | null;
  expiresAt: string | null;
  flavorText: string;
};
export type PracticeDto = {
  practice: true;
  nonRedeemable: true;
  label: string;
  run: null | {
    runId: string;
    status: string;
    currentIndex: number;
    interviewLength: number;
    dignityStart: number;
    dignityRemaining: number;
    correctCount: number;
    wrongCount: number;
    score: number;
    finalScore: number;
    rankTitle: string;
    resultType: string;
    question: PracticeQuestion | null;
  };
  feedback?: {
    wasCorrect: boolean;
    timedOut: boolean;
    roast: string;
    explanation: string;
    correctOptionId: string;
    correctAnswerText: string;
    pointsAdded: number;
    dignityLost: number;
  };
  final?: boolean;
  nextAction?: 'continue' | 'cashout_or_continue';
  cashoutAvailable?: boolean;
  endCopy?: string;
};
export const PRACTICE_LABEL =
  'Practice score. Not CHARM, no value, no rewards, not redeemable.';
const iso = (v: unknown) =>
  v === null || v === undefined
    ? null
    : isStr(v) && v.length <= 40 && !isNaN(Date.parse(v))
      ? v
      : undefined;

/** Arcade sends prompts as {en,fr,es}; the UI is English-only, so take `en`. */
const localized = (v: unknown, max: number) =>
  text(record(v) ? (v as Record<string, unknown>).en : v, max);

function question(v: unknown): PracticeQuestion | null | undefined {
  if (v === null || v === undefined) return null;
  const q = record(v);
  if (!q) return undefined;
  const opts = Array.isArray(q.options) ? q.options : null;
  if (!opts || opts.length < 2 || opts.length > 6) return undefined;
  const options = opts.map((o) => {
    const r = record(o);
    return r && isStr(r.id) && optionPattern.test(r.id) && text(r.text, 400)
      ? { id: r.id, text: r.text as string }
      : null;
  });
  const startedAt = iso(q.startedAt),
    expiresAt = iso(q.expiresAt);
  const timer =
    q.timerSeconds === null ? null : (num(q.timerSeconds, 3600) ?? undefined);
  if (
    options.includes(null) ||
    !isStr(q.id) ||
    !idPattern.test(q.id) ||
    num(q.tier, 10) === null ||
    num(q.progressNumber, 100) === null ||
    num(q.interviewLength, 100) === null ||
    !localized(q.prompt, 1200) ||
    !text(q.tierLabel, 40) ||
    startedAt === undefined ||
    expiresAt === undefined ||
    timer === undefined
  )
    return undefined;
  return {
    id: q.id,
    tier: q.tier as number,
    tierLabel: q.tierLabel as string,
    progressNumber: q.progressNumber as number,
    interviewLength: q.interviewLength as number,
    category: text(q.category, 60) ?? '',
    imageKey:
      isStr(q.imageKey) && imageKeys.has(q.imageKey)
        ? q.imageKey
        : 'activeInterview',
    prompt: localized(q.prompt, 1200) as string,
    options: options as { id: string; text: string }[],
    rewardPoints: num(q.reward) ?? 0,
    rewardGraceSeconds: num(q.rewardGraceSeconds, 3600) ?? undefined,
    timerSeconds: timer,
    startedAt,
    expiresAt,
    flavorText: text(q.flavorText, 300) ?? '',
  };
}

/**
 * Whitelist DTO for browsers. Drops everything else (payout, wallet, mode,
 * identity, unknown fields). Returns null on any malformed field.
 */
export function practiceDto(data: unknown): PracticeDto | null {
  const d = record(data);
  if (!d) return null;
  let run: PracticeDto['run'] = null;
  if (d.run !== null && d.run !== undefined) {
    const r = record(d.run);
    const q = r ? question(r.question) : undefined;
    if (
      !r ||
      q === undefined ||
      !isStr(r.runId) ||
      !uuid.test(r.runId) ||
      !text(r.status, 40) ||
      num(r.currentIndex, 100) === null ||
      num(r.interviewLength, 100) === null ||
      num(r.dignityStart, 100) === null ||
      num(r.dignityRemaining, 100) === null ||
      num(r.correctCount, 100) === null ||
      num(r.wrongCount, 100) === null
    )
      return null;
    run = {
      runId: r.runId,
      status: r.status as string,
      currentIndex: r.currentIndex as number,
      interviewLength: r.interviewLength as number,
      dignityStart: r.dignityStart as number,
      dignityRemaining: r.dignityRemaining as number,
      correctCount: r.correctCount as number,
      wrongCount: r.wrongCount as number,
      score: num(r.charmStack) ?? 0,
      finalScore: num(r.charmFinal) ?? 0,
      rankTitle: text(r.rankTitle, 80) ?? '',
      resultType: text(r.resultType, 80) ?? '',
      question: q,
    };
  }
  const out: PracticeDto = {
    practice: true,
    nonRedeemable: true,
    label: PRACTICE_LABEL,
    run,
  };
  if (d.feedback !== undefined) {
    const f = record(d.feedback);
    if (
      !f ||
      typeof f.wasCorrect !== 'boolean' ||
      typeof f.timedOut !== 'boolean' ||
      !text(f.roast, 400) ||
      !text(f.explanation, 1200) ||
      !isStr(f.correctOptionId) ||
      !optionPattern.test(f.correctOptionId) ||
      !text(f.correctAnswerText, 400) ||
      num(f.rewardAdded) === null ||
      num(f.dignityLost, 100) === null
    )
      return null;
    out.feedback = {
      wasCorrect: f.wasCorrect,
      timedOut: f.timedOut,
      roast: f.roast as string,
      explanation: f.explanation as string,
      correctOptionId: f.correctOptionId,
      correctAnswerText: f.correctAnswerText as string,
      pointsAdded: f.rewardAdded as number,
      dignityLost: f.dignityLost as number,
    };
  }
  if (typeof d.final === 'boolean') out.final = d.final;
  if (d.nextAction === 'continue' || d.nextAction === 'cashout_or_continue')
    out.nextAction = d.nextAction;
  if (typeof d.cashoutAvailable === 'boolean')
    out.cashoutAvailable = d.cashoutAvailable;
  const end = text(d.endCopy, 400);
  if (end) out.endCopy = end;
  return out;
}
