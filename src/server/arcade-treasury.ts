import 'server-only';
import { z } from 'zod';
import type { ArcadeMawPilotWallet, Prisma } from '@/generated/prisma/client';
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

export async function readArcadeBalances(
  wallet: Pick<
    ArcadeMawPilotWallet,
    'memberId' | 'treasuryMemberId' | 'currencyId'
  >,
) {
  const ids = [wallet.memberId, wallet.treasuryMemberId];
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId(ids),
  );
  const body = providerBalanceSchema.parse(response.body);
  const [owner, treasury] = exactDripMembers(body.data, ids, wallet.currencyId);
  if (body.data.length !== ids.length || (body.meta?.totalPages ?? 1) > 1)
    throw new MawPilotError(409, 'DRIP could not verify both CHARM accounts.');
  if (
    treasury.status !== 'RESOLVED' ||
    treasury.balance === null ||
    treasury.balance.startsWith('-')
  )
    throw new MawPilotError(
      409,
      'DRIP could not verify the Arcade treasury balance.',
    );
  if (
    owner.status !== 'RESOLVED' ||
    owner.balance === null ||
    owner.balance.startsWith('-')
  )
    throw new MawPilotError(
      409,
      'DRIP could not verify your linked account or its $CHARM balance.',
    );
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

export function isHolderWallet(
  wallet: Pick<ArcadeMawPilotWallet, 'fundingReference'>,
) {
  return wallet.fundingReference.startsWith('holder:');
}

/** Includes existing owner, quiz and holder backing in the same DRIP account. */
export async function arcadeLiabilities(
  store: Pick<Prisma.TransactionClient, '$queryRaw'>,
  wallet: Pick<
    ArcadeMawPilotWallet,
    'realmId' | 'currencyId' | 'treasuryMemberId'
  >,
) {
  const [row] = await store.$queryRaw<
    {
      backing: bigint;
      holderBacking: bigint;
      deposits: bigint;
      revision: bigint;
    }[]
  >`
    WITH wallets AS (
      SELECT w.*, COALESCE(q.units, 0) AS "quizUnits"
      FROM "ArcadeMawPilotWallet" w
      LEFT JOIN "ArcadeQuizReserve" q ON q."ownerId" = w."ownerId"
      WHERE w."realmId" = ${wallet.realmId}
        AND w."currencyId" = ${wallet.currencyId}
        AND w."treasuryMemberId" = ${wallet.treasuryMemberId}
    )
    SELECT
      COALESCE(SUM(w."backingUnits" + w."quizUnits"), 0)::bigint AS backing,
      COALESCE(SUM(w."backingUnits" + w."quizUnits")
        FILTER (WHERE w."fundingReference" LIKE 'holder:%'), 0)::bigint AS "holderBacking",
      COALESCE((SELECT SUM(CASE WHEN e.direction = 'BUY'
        THEN e.amount::bigint ELSE -e.amount::bigint END) * 100
        FROM "ArcadeMawExchange" e JOIN wallets h ON h."ownerId" = e."ownerId"
        WHERE e.status = 'CONFIRMED' AND e.direction IN ('BUY', 'SELL')
          AND h."fundingReference" LIKE 'holder:%'), 0)::bigint AS deposits,
      COALESCE(SUM(w.revision), 0)::bigint AS revision
    FROM wallets w
  `;
  return row;
}

export function openTreasuryExchange(
  store: Pick<Prisma.TransactionClient, 'arcadeMawExchange'>,
  wallet: Pick<
    ArcadeMawPilotWallet,
    'realmId' | 'currencyId' | 'treasuryMemberId'
  >,
) {
  return store.arcadeMawExchange.findFirst({
    where: {
      wallet: {
        realmId: wallet.realmId,
        currencyId: wallet.currencyId,
        treasuryMemberId: wallet.treasuryMemberId,
      },
      OR: [
        { status: { in: ['ARMED', 'REVIEW'] } },
        {
          status: 'QUOTED',
          authorizedAt: { not: null },
          expiresAt: { gt: new Date() },
        },
      ],
    },
    select: { id: true, status: true },
  });
}

export async function assertArcadeCoverage(
  tx: Prisma.TransactionClient,
  wallet: ArcadeMawPilotWallet,
  increase: bigint,
  treasuryAtoms: bigint,
  holderCap: bigint | null,
) {
  if (await openTreasuryExchange(tx, wallet))
    throw new MawPilotError(
      409,
      'The treasury is settling a CHARM exchange. Try again shortly.',
    );
  const total = await arcadeLiabilities(tx, wallet);
  if (increase < 0n || (total.backing + increase) * 10n ** 16n > treasuryAtoms)
    throw new MawPilotError(
      409,
      'The CHARM treasury cannot cover this payout.',
    );
  if (
    isHolderWallet(wallet) &&
    (holderCap === null ||
      total.holderBacking - total.deposits + increase > holderCap)
  )
    throw new MawPilotError(
      409,
      'The holder Arcade payout reserve cannot cover this bet.',
    );
}
