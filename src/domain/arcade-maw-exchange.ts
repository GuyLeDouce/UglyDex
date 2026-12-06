import { z } from 'zod';

export const mawExchangeAmount = z.number().int().min(1).max(99_999_999);
export const mawExchangeDirection = z.enum(['BUY', 'SELL']);
export const mawExchangeCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('quote'),
    direction: mawExchangeDirection,
    amount: mawExchangeAmount,
  }),
  z.strictObject({ action: z.literal('confirm'), id: z.uuid() }),
  z.strictObject({
    action: z.literal('reconcile'),
    id: z.uuid(),
    transactionId: z.string().regex(/^[a-f0-9]{24}$/i),
    reviewed: z.literal(true),
  }),
]);

export type MawExchangeCommand = z.infer<typeof mawExchangeCommand>;
export type MawExchangeDirection = z.infer<typeof mawExchangeDirection>;

export type MawExchangeReceipt = {
  id: string;
  direction: string;
  amount: number;
  status: 'QUOTED' | 'ARMED' | 'CONFIRMED' | 'REVIEW' | 'REJECTED';
  expiresAt: string;
  reviewAt: string | null;
};

export type MawExchangeView = {
  balanceUnits: number;
  available: boolean;
  pending: MawExchangeReceipt | null;
  latest: MawExchangeReceipt | null;
};
