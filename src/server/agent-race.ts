import 'server-only';
import { parseAbiItem, zeroAddress, type Hash, type Address } from 'viem';
import { raceStats } from '@/domain/agent8';
import type { Timing } from '@/domain/agent';
import type { NodeClient } from './agent-chain';

// Optional receipt enrichment only. Never hold up other scheduled sends on an RPC outage.
export async function raceDetails(
  c: NodeClient,
  contract: Address,
  wallet: string,
  starts: number,
  blockHash: Hash,
  hash: Hash,
  index: number,
) {
  const race: NonNullable<Timing['race']> = { position: index + 1 };
  const collect = async () => {
    const [block, logs] = await Promise.allSettled([
      c.getBlock({ blockHash }),
      c.getLogs({
        address: contract,
        blockHash,
        event: parseAbiItem(
          'event Transfer(address indexed from,address indexed to,uint256 indexed tokenId)',
        ),
        args: { from: zeroAddress },
        strict: true,
      }),
    ]);
    if (block.status === 'fulfilled')
      race.inclusion = Number(block.value.timestamp) - starts;
    if (logs.status === 'fulfilled')
      Object.assign(
        race,
        raceStats(
          index,
          hash,
          wallet,
          logs.value.map((l) => ({
            recipient: l.args.to,
            transactionHash: l.transactionHash,
            transactionIndex: l.transactionIndex,
          })),
        ),
      );
  };
  await Promise.race([
    collect().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 900)),
  ]);
  return { ...race };
}
