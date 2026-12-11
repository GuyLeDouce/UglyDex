import { z } from 'zod';

export const economyTestAmount = 10;
export const economyTestId = /^[a-f0-9]{24}$/i;
export const economyTestCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('inspect'),
  }),
  z.strictObject({
    action: z.literal('record_dashboard'),
    transactionId: z.string().regex(economyTestId),
    reviewed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('prepare'),
    leg: z.enum(['out', 'return']),
  }),
  z.strictObject({
    action: z.literal('send'),
    quoteId: z.uuid(),
    confirmation: z.enum(['SEND 10 CHARM', 'RETURN 10 CHARM']),
    reviewed: z.literal(true),
  }),
]);
export type EconomyTestCommand = z.infer<typeof economyTestCommand>;
export type TestLeg = 'out' | 'return';

export const economyTestQuote = z.strictObject({
  leg: z.enum(['out', 'return']),
  ownerDiscord: z.string().regex(/^\d{17,20}$/),
  ownerMember: z.string().regex(economyTestId),
  recipientMember: z.string().regex(economyTestId),
  realm: z.string().regex(economyTestId),
  currency: z.string().regex(economyTestId),
  commit: z.string().regex(/^[a-f0-9]{7,40}$/),
  ownerBalance: z.string().regex(/^\d{1,47}(?:\.\d{1,18})?$/),
  recipientBalance: z.string().regex(/^\d{1,47}(?:\.\d{1,18})?$/),
  expiresAt: z.string().datetime(),
});
export type EconomyTestQuote = z.infer<typeof economyTestQuote>;

function units(balance: string) {
  const [whole, fraction = ''] = balance.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}

export function canSendTest(q: EconomyTestQuote) {
  if (q.ownerMember === q.recipientMember) return false;
  const from = q.leg === 'out' ? q.ownerBalance : q.recipientBalance;
  return units(from) >= BigInt(economyTestAmount) * 10n ** 18n;
}

export function matchesTestAccounts(a: EconomyTestQuote, b: EconomyTestQuote) {
  return (
    a.ownerDiscord === b.ownerDiscord &&
    a.ownerMember === b.ownerMember &&
    a.recipientMember === b.recipientMember &&
    a.realm === b.realm &&
    a.currency === b.currency
  );
}

export function matchesOutgoingObservation(
  before: EconomyTestQuote,
  after: EconomyTestQuote,
) {
  const amount = BigInt(economyTestAmount) * 10n ** 18n;
  return (
    matchesTestAccounts(before, after) &&
    units(after.ownerBalance) === units(before.ownerBalance) - amount &&
    units(after.recipientBalance) === units(before.recipientBalance) + amount
  );
}

export function matchesRestoredObservation(
  before: EconomyTestQuote,
  after: EconomyTestQuote,
) {
  return (
    matchesTestAccounts(before, after) &&
    units(after.ownerBalance) === units(before.ownerBalance) &&
    units(after.recipientBalance) === units(before.recipientBalance)
  );
}

const receiptSchema = z.object({
  id: z.string().min(1).max(200),
  senderId: z.string(),
  recipientId: z.string(),
  currencyId: z.string(),
  balance: z.string().regex(/^\d{1,47}(?:\.\d{1,18})?$/),
  success: z.boolean().optional(),
  error: z.unknown().optional(),
  amount: z.number().optional(),
});

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const receiptFields = [
  'id',
  'senderId',
  'recipientId',
  'currencyId',
  'balance',
  'success',
  'error',
  'amount',
] as const;

/** Store only fixed field/type labels, never raw provider text, IDs or errors. */
export function summarizeTestReceipt(raw: unknown) {
  const outer = objectRecord(raw);
  const inner = objectRecord(outer?.data);
  const body = inner ?? outer;
  return {
    shape: inner ? 'wrapped' : outer ? 'object' : 'other',
    fields: receiptFields.map((field) => ({
      field,
      type:
        !body || !Object.hasOwn(body, field)
          ? 'missing'
          : body[field] === null
            ? 'null'
            : typeof body[field],
    })),
    conflictingEnvelope: outer?.success === false || outer?.error != null,
  };
}

export function validateDripTransferReceipt(
  raw: unknown,
  expected: {
    sender: string;
    recipient: string;
    currency: string;
    amount: number;
  },
) {
  const outer = objectRecord(raw);
  if (!outer || outer.success === false || outer.error != null) return null;
  const inner = objectRecord(outer.data);
  // A complete documented receipt may be carried in a data envelope.
  // Never accept a generic success flag or an empty acknowledgment.
  const parsed = receiptSchema.safeParse(inner ?? outer);
  if (!parsed.success) return null;
  const data = parsed.data;
  if (
    data.success === false ||
    data.error != null ||
    (data.amount !== undefined && data.amount !== expected.amount) ||
    data.senderId !== expected.sender ||
    data.recipientId !== expected.recipient ||
    data.currencyId !== expected.currency
  )
    return null;
  if (inner) {
    for (const field of receiptFields) {
      if (
        field !== 'error' &&
        field !== 'success' &&
        Object.hasOwn(outer, field) &&
        outer[field] !== inner[field]
      )
        return null;
    }
    if (outer.success !== undefined && outer.success !== true) return null;
  }
  // The documented response does not establish that id is a transaction ID.
  return { responseId: data.id, reportedBalance: data.balance };
}

// Some legacy realms acknowledge creation without the complete receipt.
// Explicit failure or contradictory transfer details still require review.
export function contradictsDripTransfer(
  raw: unknown,
  expected: {
    sender: string;
    recipient: string;
    currency: string;
    amount: number;
  },
) {
  const outer = objectRecord(raw);
  return [outer, objectRecord(outer?.data)].some(
    (body) =>
      body !== null &&
      (body.success === false ||
        body.error != null ||
        (body.senderId !== undefined && body.senderId !== expected.sender) ||
        (body.recipientId !== undefined &&
          body.recipientId !== expected.recipient) ||
        (body.currencyId !== undefined &&
          body.currencyId !== expected.currency) ||
        (body.amount !== undefined &&
          body.amount !== expected.amount &&
          body.amount !== String(expected.amount))),
  );
}

export function validateTestReceipt(raw: unknown, quote: EconomyTestQuote) {
  const outbound = quote.leg === 'out';
  return validateDripTransferReceipt(raw, {
    sender: outbound ? quote.ownerMember : quote.recipientMember,
    recipient: outbound ? quote.recipientMember : quote.ownerMember,
    currency: quote.currency,
    amount: economyTestAmount,
  });
}

export const transferDiagnosticStages = [
  'pre_send',
  'network',
  'http',
  'response_body',
  'response_json',
  'receipt_validation',
  'audit_write',
  'acknowledged',
] as const;

export type TransferDiagnosticStage = (typeof transferDiagnosticStages)[number];

export const transferDiagnosticSchema = z.object({
  leg: z.enum(['out', 'return']),
  stage: z.enum(transferDiagnosticStages),
  httpStatus: z.number().int().min(100).max(599).nullable(),
  responseBytes: z.number().int().min(0).max(65536).nullable(),
  contentType: z.enum(['json', 'other', 'missing']),
  receiptShape: z
    .object({
      shape: z.enum(['wrapped', 'object', 'other']),
      fields: z
        .array(
          z.object({
            field: z.enum(receiptFields),
            type: z.enum([
              'missing',
              'null',
              'string',
              'number',
              'boolean',
              'object',
              'undefined',
              'function',
              'symbol',
              'bigint',
            ]),
          }),
        )
        .max(receiptFields.length),
      conflictingEnvelope: z.boolean(),
    })
    .nullable(),
});

export type TransferDiagnostic = z.infer<typeof transferDiagnosticSchema>;

export type EconomyTestStatus =
  'not_started' | 'outstanding' | 'complete' | 'review_required';

export function economyTestStatus(actions: string[]): EconomyTestStatus {
  if (actions.length === 0) return 'not_started';
  const expected = [
    'ECONOMY_TEST_ARM_OUT',
    'ECONOMY_TEST_ACK_OUT',
    'ECONOMY_TEST_ARM_RETURN',
    'ECONOMY_TEST_ACK_RETURN',
  ];
  if (
    actions.length > expected.length ||
    new Set(actions).size !== actions.length ||
    expected
      .slice(0, actions.length)
      .some((action) => !actions.includes(action))
  )
    return 'review_required';
  if (actions.length === 2) return 'outstanding';
  if (actions.length === 4) return 'complete';
  return 'review_required';
}
