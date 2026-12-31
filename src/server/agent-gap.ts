import 'server-only';
import type { AgentJob } from '@/generated/prisma/client';
import { db } from './db';

// Serialize with arm/cancel. Only a successful, versioned close of an unsent
// order can retire its dependent suffix. Never touch submissions in flight.
export async function closeUnsent(
  j: AgentJob,
  status: 'blocked' | 'expired',
  note: string,
  watch?: string,
) {
  return db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${j.address}, 2873))`;
    const scope = {
      address: j.address,
      actor: j.actor,
      status: 'armed',
      attempts: 0,
      releasedAt: null,
    };
    const closed = await tx.agentJob.updateMany({
      where: { ...scope, id: j.id, updatedAt: j.updatedAt, txHash: j.txHash },
      data: { status, note, watch, checkpoint: null, sealed: null },
    });
    if (!closed.count) return closed;
    await tx.agentJob.updateMany({
      where: { ...scope, starts: { gt: j.starts } },
      data: {
        status: 'blocked',
        sealed: null,
        checkpoint: null,
        note: 'Earlier order did not submit. Nonce gap possible. Rebuild in Activity and sign again.',
      },
    });
    return closed;
  });
}
