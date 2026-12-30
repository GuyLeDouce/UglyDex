import 'server-only';
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { rpcUrls } from './agent-chain';
import { summarize, type Sample } from '@/domain/competition';

async function sample(url: string): Promise<Sample> {
  const c = createPublicClient({
    chain: sepolia,
    ccipRead: false,
    transport: http(url, { batch: true, timeout: 3400, retryCount: 0 }),
  });
  const [chain, head, h] = await Promise.all([
    c.getChainId(),
    c.getBlock(),
    c.getFeeHistory({
      blockCount: 8,
      blockTag: 'latest',
      rewardPercentiles: [75],
    }),
  ]);
  const age = Date.now() / 1000 - Number(head.timestamp);
  const end = h.oldestBlock + BigInt(h.gasUsedRatio.length) - 1n;
  if (
    chain !== sepolia.id ||
    age > 90 ||
    age < -15 ||
    head.baseFeePerGas == null ||
    end < head.number - 1n ||
    end > head.number + 1n ||
    h.gasUsedRatio.length < 4 ||
    h.reward?.length !== h.gasUsedRatio.length
  )
    throw Error('Incomplete fee history');
  if (
    h.reward.some((r) => typeof r[0] !== 'bigint' || r[0] < 0n) ||
    h.gasUsedRatio.some((v) => !Number.isFinite(v) || v < 0 || v > 1)
  )
    throw Error('Invalid sample');
  const tips = h.reward
    .map((row) => row[0])
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    provider: new URL(url).hostname,
    block: Number(head.number),
    base: head.baseFeePerGas,
    tip: tips[Math.floor(tips.length / 2)],
    fill: h.gasUsedRatio.reduce((a, b) => a + b, 0) / h.gasUsedRatio.length,
  };
}
let cached:
  { until: number; value: Promise<ReturnType<typeof summarize>> } | undefined;
export function feeMarket() {
  if (!cached || cached.until <= Date.now())
    cached = {
      until: Date.now() + 6000,
      value: Promise.allSettled(rpcUrls().map(sample)).then((rows) =>
        summarize(
          rows.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
        ),
      ),
    };
  return cached.value;
}
