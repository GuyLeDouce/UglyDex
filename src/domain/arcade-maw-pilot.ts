import { z } from 'zod';

export const mawBets = [5, 10, 25, 50, 100, 250] as const;
export const mawRevisionLimit = 999_999_999;
export const mawPilotRoundInput = z
  .object({
    requestId: z.string().uuid(),
    revision: z.number().int().min(0).max(mawRevisionLimit),
    bet: z.literal(mawBets),
    portalBoost: z.boolean(),
    buyBonus: z.boolean(),
  })
  .strict()
  .refine((round) => !(round.buyBonus && round.portalBoost));

export type MawPilotRoundInput = z.infer<typeof mawPilotRoundInput>;

export type MawPilotSnapshot = {
  balanceUnits: number;
  availableBackingUnits: number;
  treasuryTopUp?: boolean;
  revision: number;
};
