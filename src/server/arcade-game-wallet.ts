import 'server-only';
import type { ArcadeMawPilotWallet, Prisma } from '@/generated/prisma/client';
import { mawRevisionLimit } from '@/domain/arcade-maw-pilot';
import {
  practiceMaxRevision,
  practiceMaxUnits,
} from '@/domain/arcade-practice-ledger';
import { arcadePracticeOwner, type ArcadeAccess } from './arcade-bridge';
import { boundWallet, MawPilotError, pilotConfig } from './arcade-maw-pilot';

export type GameWallet = {
  units: bigint;
  revision: number;
  real?: ArcadeMawPilotWallet;
};
const practiceEntryKinds = {
  minefield: ['MINE_ENTRY', 'MINE_PAY'],
  higher: ['HIGHER_ENTRY', 'HIGHER_PAY'],
  quiz: ['QUIZ_ENTRY', 'QUIZ_PAY'],
};

export async function gameWallet(
  tx: Prisma.TransactionClient,
  access: ArcadeAccess,
  practice: boolean,
): Promise<GameWallet | null> {
  if (practice)
    return tx.arcadePracticeWallet.findUnique({
      where: { ownerId: arcadePracticeOwner(access) },
      select: { units: true, revision: true },
    });
  const config = pilotConfig();
  const wallet = config && (await boundWallet(tx, access, config));
  return wallet
    ? { units: wallet.units, revision: wallet.revision, real: wallet }
    : null;
}

export async function moveGameWallet(
  tx: Prisma.TransactionClient,
  ownerId: string,
  wallet: GameWallet,
  practice: boolean,
  stake: bigint,
  award: bigint,
  id: string,
  game: keyof typeof practiceEntryKinds,
  backing?: bigint,
) {
  const units = wallet.units - stake + award;
  const revision = wallet.revision + 1;
  if (practice) {
    if (
      units < 0n ||
      units > BigInt(practiceMaxUnits) ||
      revision > practiceMaxRevision
    )
      throw new MawPilotError(409, 'Practice wallet limit reached.');
    await tx.arcadePracticeWallet.update({
      where: { ownerId },
      data: { units, revision },
    });
    await tx.arcadePracticeEntry.create({
      data: {
        ownerId,
        revision,
        kind: practiceEntryKinds[game][stake ? 0 : 1],
        stakeUnits: stake,
        awardUnits: award,
        balanceUnits: units,
        request: { roundId: id },
        response: { roundId: id },
      },
    });
  } else {
    if (
      units < 0n ||
      !wallet.real ||
      units > (backing ?? wallet.real.backingUnits) ||
      revision > mawRevisionLimit
    )
      throw new MawPilotError(409, 'Real Credits could not settle this round.');
    await tx.arcadeMawPilotWallet.update({
      where: { ownerId },
      data: {
        units,
        revision,
        ...(backing !== undefined && { backingUnits: backing }),
      },
    });
  }
}
