import { describe, expect, it } from 'vitest';
import {
  economyTestCommand,
  economyTestQuote,
  economyTestStatus,
  canSendTest,
  matchesOutgoingObservation,
  matchesRestoredObservation,
  validateTestReceipt,
  summarizeTestReceipt,
  contradictsDripTransfer,
} from '@/domain/arcade-economy-test';

const quote = economyTestQuote.parse({
  leg: 'out',
  ownerDiscord: '333333333333333333',
  ownerMember: 'a'.repeat(24),
  recipientMember: 'b'.repeat(24),
  realm: 'c'.repeat(24),
  currency: 'd'.repeat(24),
  commit: 'e'.repeat(40),
  ownerBalance: '100.125',
  recipientBalance: '5.25',
  expiresAt: '2026-12-03T00:00:00.000Z',
});
const after = {
  ...quote,
  leg: 'return' as const,
  ownerBalance: '90.125',
  recipientBalance: '15.25',
};
describe('isolated account transfer diagnostic', () => {
  it('has no variable amount, destination, game, or credit operation', () => {
    const send = {
      action: 'send',
      quoteId: '11111111-1111-4111-8111-111111111111',
      confirmation: 'SEND 10 CHARM',
      reviewed: true,
    };
    expect(economyTestCommand.safeParse(send).success).toBe(true);
    for (const body of [
      { ...send, amount: 100 },
      { ...send, recipientId: 'other' },
      { ...send, reviewed: false },
      { ...send, confirmation: 'SEND 100 CHARM' },
      { action: 'EXCHANGE', amount: 10 },
      { action: 'SPIN', amount: 10 },
    ])
      expect(economyTestCommand.safeParse(body).success).toBe(false);
  });
  it('requires sufficient exact balance and distinct parties', () => {
    expect(canSendTest(quote)).toBe(true);
    expect(
      canSendTest({ ...quote, ownerBalance: '9.999999999999999999' }),
    ).toBe(false);
    expect(canSendTest({ ...quote, recipientMember: quote.ownerMember })).toBe(
      false,
    );
    expect(canSendTest(after)).toBe(true);
  });
  it('checks both account observations exactly and refuses changes', () => {
    expect(matchesOutgoingObservation(quote, after)).toBe(true);
    expect(
      matchesOutgoingObservation(quote, { ...after, ownerBalance: '90.126' }),
    ).toBe(false);
    expect(
      matchesOutgoingObservation(quote, {
        ...after,
        recipientMember: 'f'.repeat(24),
      }),
    ).toBe(false);
    expect(matchesRestoredObservation(quote, { ...quote, leg: 'return' })).toBe(
      true,
    );
    expect(matchesRestoredObservation(quote, after)).toBe(false);
  });
  it('accepts only the documented matching receipt identity', () => {
    const receipt = {
      id: 'response-id',
      senderId: quote.ownerMember,
      recipientId: quote.recipientMember,
      currencyId: quote.currency,
      balance: '90.125',
    };
    expect(validateTestReceipt(receipt, quote)).toEqual({
      responseId: 'response-id',
      reportedBalance: '90.125',
    });
    for (const bad of [
      {},
      { ...receipt, senderId: quote.recipientMember },
      { ...receipt, currencyId: 'other' },
      { ...receipt, recipientId: 'other' },
    ])
      expect(validateTestReceipt(bad, quote)).toBeNull();
    expect(validateTestReceipt(receipt, after)).toBeNull();
  });
  it('accepts complete matching wrapped receipts and rejects ambiguous envelopes', () => {
    const receipt = {
      id: 'response-id',
      senderId: quote.ownerMember,
      recipientId: quote.recipientMember,
      currencyId: quote.currency,
      balance: '90.125',
    };
    expect(
      validateTestReceipt({ success: true, data: receipt }, quote),
    ).toEqual(validateTestReceipt(receipt, quote));
    for (const value of [
      { success: true },
      { success: false, data: receipt },
      { error: 'conflict', data: receipt },
      { amount: 11, data: receipt },
      { senderId: quote.recipientMember, data: receipt },
      { data: { ...receipt, currencyId: 'wrong' } },
      { data: { ...receipt, error: 'conflict' } },
      { data: { ...receipt, balance: 'invalid' } },
    ])
      expect(validateTestReceipt(value, quote)).toBeNull();
  });
  it('summarizes only known field names and types, not untrusted data', () => {
    const safe = summarizeTestReceipt({
      data: {
        id: 'private-provider-value',
        balance: '90.125',
        token: 'private-token',
      },
      error: 'private-message',
    });
    expect(safe.shape).toBe('wrapped');
    expect(safe.conflictingEnvelope).toBe(true);
    expect(safe.fields).toContainEqual({ field: 'balance', type: 'string' });
    expect(safe.fields).toContainEqual({ field: 'senderId', type: 'missing' });
    expect(JSON.stringify(safe)).not.toContain('private');
    expect(JSON.stringify(safe)).not.toContain('token');
  });
  it('distinguishes a minimal creation acknowledgment from contradictory data', () => {
    const expected = {
      sender: quote.ownerMember,
      recipient: quote.recipientMember,
      currency: quote.currency,
      amount: 10,
    };
    expect(contradictsDripTransfer({ success: true }, expected)).toBe(false);
    expect(contradictsDripTransfer({ data: { amount: '10' } }, expected)).toBe(
      false,
    );
    expect(contradictsDripTransfer({ success: false }, expected)).toBe(true);
    expect(
      contradictsDripTransfer({ data: { recipientId: 'other' } }, expected),
    ).toBe(true);
  });
  it('blocks repeats, ambiguous sends and inconsistent records', () => {
    const out = 'ECONOMY_TEST_ARM_OUT';
    const ack = 'ECONOMY_TEST_ACK_OUT';
    const ret = 'ECONOMY_TEST_ARM_RETURN';
    const done = 'ECONOMY_TEST_ACK_RETURN';
    expect(economyTestStatus([])).toBe('not_started');
    expect(economyTestStatus([out])).toBe('review_required');
    expect(economyTestStatus([out, ack])).toBe('outstanding');
    expect(economyTestStatus([out, ack, ret])).toBe('review_required');
    expect(economyTestStatus([out, ack, ret, done])).toBe('complete');
    expect(economyTestStatus([ack])).toBe('review_required');
    expect(economyTestStatus([out, out])).toBe('review_required');
  });
});
