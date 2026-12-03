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

export function validateTestReceipt(raw: unknown, quote: EconomyTestQuote) {
  const parsed = z
    .object({
      id: z.string().min(1).max(200),
      senderId: z.string(),
      recipientId: z.string(),
      currencyId: z.string(),
      balance: z.string().regex(/^\d{1,47}(?:\.\d{1,18})?$/),
      success: z.boolean().optional(),
      error: z.unknown().optional(),
      amount: z.number().optional(),
    })
    .safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  const sender =
    quote.leg === 'out' ? quote.ownerMember : quote.recipientMember;
  const recipient =
    quote.leg === 'out' ? quote.recipientMember : quote.ownerMember;
  if (
    data.success === false ||
    (data.error !== undefined && data.error !== null) ||
    (data.amount !== undefined && data.amount !== economyTestAmount) ||
    data.senderId !== sender ||
    data.recipientId !== recipient ||
    data.currencyId !== quote.currency
  )
    return null;
  // The documented response does not establish that id is a transaction ID.
  return { responseId: data.id, reportedBalance: data.balance };
}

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
