import 'server-only';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { exactDripMembers } from '@/integrations/drip';
import { holderReserveLimit } from './arcade-bridge';
import { pilotConfig } from './arcade-maw-pilot';
import {
  arcadeLiabilities,
  charmAtoms,
  openTreasuryExchange,
} from './arcade-treasury';
import { db } from './db';
import { dripRead } from './drip-sync';
import { log } from './log';

const memberResponse = z.object({
  data: z.array(z.unknown()).length(1),
  meta: z.object({ totalPages: z.number().int().optional() }).optional(),
});

async function holderReserveStatus() {
  const cap = holderReserveLimit();
  const config = pilotConfig();
  if (
    !cap ||
    !config ||
    process.env.ARCADE_MAW_CHARM_EXCHANGE_ENABLED !== '1' ||
    process.env.ARCADE_ECONOMY_TEST_ENABLED === '1' ||
    !process.env.ARCADE_ECONOMY_TEST_WRITE_API_KEY ||
    process.env.ARCADE_TREASURY_TOP_UP_ENABLED !== '1'
  )
    return 'configuration_unavailable';
  const wallet = {
    realmId: config.realm,
    currencyId: config.currency,
    treasuryMemberId: config.treasury,
  };
  const store = db();
  const before = await arcadeLiabilities(store, wallet);
  const response = await dripRead((reader) =>
    reader.searchMembersByDripId([config.treasury]),
  );
  const body = memberResponse.parse(response.body);
  const [treasury] = exactDripMembers(
    body.data,
    [config.treasury],
    config.currency,
  );
  if (
    (body.meta?.totalPages ?? 1) > 1 ||
    treasury.status !== 'RESOLVED' ||
    treasury.balance === null ||
    treasury.balance.startsWith('-')
  )
    return 'provider_unverified';
  if (await openTreasuryExchange(store, wallet)) return 'exchange_pending';
  const total = await arcadeLiabilities(store, wallet);
  if (before.revision !== total.revision || before.backing !== total.backing)
    return 'wallets_changed';
  const unallocated = cap - (total.holderBacking - total.deposits);
  const required = total.backing + (unallocated > 0n ? unallocated : 0n);
  return charmAtoms(treasury.balance) >= required * 10n ** 16n
    ? 'covered'
    : 'insufficient_treasury';
}

export async function logHolderReserveReadiness() {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const status = await holderReserveStatus();
      log('arcade.holder_reserve_readiness', { status });
      return;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'DRIP_BUDGET_WAIT') {
        log('arcade.holder_reserve_readiness', {
          status: 'provider_unverified',
        });
        return;
      }
      await delay(8000 + attempt * 2000);
    }
  }
  log('arcade.holder_reserve_readiness', { status: 'rate_limited' });
}
