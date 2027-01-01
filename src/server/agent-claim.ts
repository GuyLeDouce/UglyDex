import 'server-only';
import type { AgentJob } from '@/generated/prisma/client';
import { db } from './db';

// One statement, one implicit transaction. Lock the profile before touching
// the job, just as stop does. A stale version must never authorize a retry.
export async function claimDispatch(
  j: AgentJob,
  ceiling: string,
  chosen?: {
    plan: import('@/domain/agent').Plan;
    hash: string;
    sealed: string;
  },
) {
  if (
    chosen &&
    (j.status !== 'armed' || j.attempts !== 0 || j.releasedAt != null)
  )
    return null;
  const now = new Date();
  // The versioned job is already in memory. Avoid returning encrypted
  // transactions, proofs, history and telemetry over the dispatch connection.
  type Delta = Pick<
    AgentJob,
    'updatedAt' | 'attempts' | 'txHash' | 'nextCheck' | 'status' | 'note'
  >;
  const [row] = await db().$queryRaw<Delta[]>`
 WITH owner AS MATERIALIZED (
 SELECT address FROM "AgentProfile"
 WHERE address=${j.address} AND enabled AND actor=${j.actor} AND ceiling=${ceiling}
 FOR UPDATE
 ), gate AS MATERIALIZED (
 SELECT owner.address, EXISTS (
 SELECT 1 FROM "AgentJob" prior WHERE prior.address=owner.address
 AND prior.starts < ${j.starts}::timestamp AND prior.status IN ('armed','pending','broadcasting')
 ) AS waiting FROM owner
 )
 UPDATE "AgentJob" AS job SET
 plan=CASE WHEN gate.waiting THEN job.plan ELSE coalesce(${chosen ? JSON.stringify(chosen.plan) : null}::jsonb,job.plan) END,
 "txHash"=CASE WHEN gate.waiting THEN job."txHash" ELSE coalesce(${chosen?.hash ?? null}::text,job."txHash") END,
 sealed=CASE WHEN gate.waiting THEN job.sealed ELSE coalesce(${chosen?.sealed ?? null}::text,split_part(job.sealed,'.',1)) END,
 status=CASE WHEN gate.waiting THEN job.status ELSE 'broadcasting' END,
 note=CASE WHEN gate.waiting THEN 'Waiting for previous receipt' ELSE 'Signed transaction released for submission' END,
 attempts=job.attempts+CASE WHEN gate.waiting THEN 0 ELSE 1 END,
 "updatedAt"=greatest(${now}::timestamp,job."updatedAt"+interval '1 millisecond'),
 "nextCheck"=${now}::timestamp+CASE WHEN gate.waiting THEN interval '1500 milliseconds' ELSE interval '30 seconds' END
 FROM gate WHERE job.address=gate.address AND job.id=${j.id} AND job.actor=${j.actor}
 AND job.status=${j.status} AND job.status IN ('armed','broadcasting')
 AND job."updatedAt"=${j.updatedAt}::timestamp AND job.attempts=${j.attempts}
 AND job."txHash"=${j.txHash} AND job.sealed IS NOT NULL
 AND job.starts=${j.starts}::timestamp AND job.starts<=${now}::timestamp AND job.expires>${now}::timestamp
 RETURNING job."updatedAt",job.attempts,job."txHash",job."nextCheck",job.status,job.note`;
  if (!row || row.attempts !== j.attempts + 1) return null;
  return {
    ...j,
    ...row,
    plan: chosen?.plan ?? j.plan,
    sealed: chosen?.sealed ?? j.sealed?.split('.', 1)[0] ?? null,
  };
}
