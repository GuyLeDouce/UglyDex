import 'server-only';
import { type Hash } from 'viem';
import { sepoliaClient } from './agent-chain';
import { db } from './db';
import { formatEther } from 'viem';
export async function recordFor(address: string, actor: string) {
  const [row] = await db().$queryRaw<
    {
      samples: number;
      median: number | null;
      p95: number | null;
      confirmation: number | null;
      gasPercent: number | null;
      wins: number;
      failed: number;
      cancelled: number;
      minted: number;
      gas: string;
      missing: number;
      fastest: number | null;
      average: number | null;
    }[]
  >`
 SELECT count("releasedAt")::int samples,
 (percentile_cont(0.5) within group(order by extract(epoch from ("releasedAt"-starts))*1000))::int median,
 (percentile_disc(0.95) within group(order by extract(epoch from ("releasedAt"-starts))*1000))::int p95,
 (avg(extract(epoch from ("updatedAt"-"releasedAt"))*1000) filter(where status='minted'))::int confirmation,
 round(100*sum("gasWei"::numeric)/nullif(sum((plan->>'fee')::numeric*1500000*1000000000) filter(where "gasWei" is not null),0),2)::float8 "gasPercent",
 count(*) FILTER(WHERE status='minted')::int wins,
 count(*) FILTER(WHERE status NOT IN ('minted','cancelled','review'))::int failed,
 count(*) FILTER(WHERE status='cancelled')::int cancelled,
 coalesce(sum((plan->>'quantity')::int) FILTER(WHERE status='minted'),0)::int minted,
 coalesce(sum("gasWei"::numeric),0)::text gas,
 count(*) FILTER(WHERE "gasWei" IS NULL AND attempts>0)::int missing,
 min(extract(epoch from ("releasedAt"-starts))*1000)::int fastest,
 avg(extract(epoch from ("releasedAt"-starts))*1000)::int average
 FROM "AgentJob" WHERE address=${address} AND actor=${actor} AND status NOT IN ('armed','pending','broadcasting')`;
  const reasons = await db().agentJob.groupBy({
    by: ['status', 'note'],
    where: {
      address,
      actor,
      status: {
        notIn: ['armed', 'pending', 'broadcasting', 'minted', 'cancelled'],
      },
    },
    _count: true,
    orderBy: { _count: { status: 'desc' } },
    take: 5,
  });
  return {
    ...row,
    gas: formatEther(BigInt(row.gas)),
    reasons: reasons.map((r) => r.status + ' ×' + r._count + ' · ' + r.note),
  };
}

// Do not touch updatedAt or trigger retrospective Discord alerts.
export async function reconcileFees() {
  const c = sepoliaClient();
  const jobs = await db().agentJob.findMany({
    where: { gasWei: null, status: { in: ['minted', 'reverted'] } },
    select: { txHash: true, address: true },
    take: 10,
  });
  if (!jobs.length || (await c.getChainId()) !== 11155111) return;
  for (const j of jobs) {
    const r = await c
      .getTransactionReceipt({ hash: j.txHash as Hash })
      .catch(() => null);
    if (
      r &&
      r.from.toLowerCase() === j.address &&
      r.transactionHash === j.txHash
    ) {
      const gas = String(r.gasUsed * r.effectiveGasPrice);
      await db()
        .$executeRaw`UPDATE "AgentJob" SET "gasWei"=${gas} WHERE "txHash"=${j.txHash} AND "gasWei" IS NULL`;
    }
  }
}
