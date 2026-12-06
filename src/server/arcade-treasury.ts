import 'server-only';
import { z } from 'zod';
import type { ArcadeMawPilotWallet } from '@/generated/prisma/client';
import { exactDripMembers, exactMembers } from '@/integrations/drip';
import { dripRead } from './drip-sync';

const providerBalanceSchema = z.object({
  data: z.array(z.unknown()),
  meta: z.object({ totalPages: z.number().int().optional() }).optional(),
});

export class MawPilotError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function arcadeTreasuryTopUpEnabled() {
  return process.env.ARCADE_TREASURY_TOP_UP_ENABLED === '1';
}

export class TreasuryBalanceRequired extends Error {
  constructor(
    public readonly wallet: ArcadeMawPilotWallet,
    public readonly uglyBot: boolean,
  ) {
    super('Fresh Arcade treasury balance required.');
  }
}

export async function readArcadeBalances(wallet: ArcadeMawPilotWallet) {
  const ids = [wallet.memberId, wallet.treasuryMemberId];
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId(ids),
  );
  const body = providerBalanceSchema.parse(response.body);
  const [owner, treasury] = exactDripMembers(body.data, ids, wallet.currencyId);
  if (
    body.data.length !== ids.length ||
    (body.meta?.totalPages ?? 1) > 1 ||
    owner.status !== 'RESOLVED' ||
    treasury.status !== 'RESOLVED' ||
    owner.balance === null ||
    treasury.balance === null ||
    owner.balance.startsWith('-') ||
    treasury.balance.startsWith('-')
  )
    throw new MawPilotError(409, 'DRIP could not verify both CHARM accounts.');
  return { owner: owner.balance, treasury: treasury.balance };
}

export function charmAtoms(balance: string) {
  const [whole, decimal = ''] = balance.split('.');
  return BigInt(whole) * 10n ** 18n + BigInt(decimal.padEnd(18, '0'));
}

export async function readTreasuryBacking(request: TreasuryBalanceRequired) {
  const { wallet } = request;
  if (!request.uglyBot) {
    const balances = await readArcadeBalances(wallet);
    return charmAtoms(balances.treasury);
  }

  const bot = process.env.UGLYBOT_BOT_DISCORD_ID;
  if (!bot || !/^\d{17,20}$/.test(bot))
    throw new MawPilotError(
      409,
      'The UglyBot treasury identity is unavailable.',
    );
  const response = await dripRead((reader) => reader.searchMembers([bot]));
  const body = providerBalanceSchema.parse(response.body);
  const [treasury] = exactMembers(body.data, [bot], wallet.currencyId);
  if (
    body.data.length !== 1 ||
    (body.meta?.totalPages ?? 1) > 1 ||
    treasury.status !== 'RESOLVED' ||
    treasury.dripMemberId !== wallet.treasuryMemberId ||
    treasury.balance === null ||
    treasury.balance.startsWith('-')
  )
    throw new MawPilotError(
      409,
      'DRIP could not verify UglyBot as the Arcade treasury.',
    );
  return charmAtoms(treasury.balance);
}
