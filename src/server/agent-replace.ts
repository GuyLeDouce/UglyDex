import { broadcast, prepare } from './agent-relay';
import 'server-only';
import { type Address, type Hex } from 'viem';
import { replacement } from '@/domain/competition';
import {
  costs,
  checkCost,
  planFields,
  expires,
  liveStates,
  exactMint,
} from '@/domain/agent';
import { db } from './db';
import { checkSigned } from './agent-guard';
import { RuleError, inspectDrop, sepoliaClient } from './agent-chain';
import { scout, validateTerms } from './agent-scout';

export async function replacePending(
  actor: string,
  wallet: Address,
  id: string,
  raw: Hex,
  tier: number,
) {
  const address = wallet.toLowerCase(),
    c = sepoliaClient();
  const j = await db().agentJob.findFirst({
    where: { actor, address, id, status: 'pending', priorHash: null },
  });
  if (!j) throw new RuleError('Only one speed-up per pending mint.');
  let p;
  try {
    p = planFields.parse(replacement(planFields.parse(j.plan), tier));
  } catch {
    throw new RuleError('Replacement exceeds the original limits.');
  }
  if (Date.now() >= expires(p) * 1000)
    throw new RuleError('Replacement window closed.');
  const hash = await checkSigned(p, wallet, raw);
  const [info, s, previous, b, gas] = await Promise.all([
    inspectDrop(c, wallet, p),
    scout(c, wallet, p.contract),
    c.getTransaction({ hash: j.txHash as Hex }),
    c.getBlock(),
    c.estimateGas({ account: wallet, ...exactMint(p, wallet) }),
  ]);
  validateTerms(s, p);
  const t = exactMint(p, wallet);
  if (
    b.baseFeePerGas == null ||
    Number(b.timestamp) < Date.now() / 1000 - 90 ||
    s.codeHash !== info.codeHash ||
    previous.hash !== j.txHash ||
    previous.to?.toLowerCase() !== p.contract.toLowerCase() ||
    previous.input !== t.data ||
    previous.value !== t.value ||
    previous.blockNumber !== null ||
    previous.nonce !== p.nonce ||
    previous.from.toLowerCase() !== address ||
    gas > t.gas ||
    Number(b.timestamp) >= expires(p) ||
    (b.baseFeePerGas ?? 0n) + t.maxPriorityFeePerGas > t.maxFeePerGas
  )
    throw new RuleError('Replacement no longer eligible.');
  await db().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${address}, 2873))`;
    const profile = await tx.agentProfile.findUnique({ where: { address } });
    if (!profile?.enabled || profile.actor !== actor)
      throw new RuleError('Agent paused.');
    checkCost(p, profile.ceiling);
    const rest = await tx.agentJob.findMany({
      where: { address, id: { not: id }, status: { in: liveStates } },
      select: { plan: true },
    });
    const total = rest.reduce(
      (sum, row) => sum + costs(planFields.parse(row.plan)).total,
      costs(p).total,
    );
    if (total > info.balance || total > 20000000000000000n)
      throw new RuleError('Queue budget exceeded.');
    const claim = await tx.agentJob.updateMany({
      where: {
        id,
        status: 'pending',
        priorHash: null,
        actor,
        address,
        updatedAt: j.updatedAt,
        txHash: j.txHash,
        expires: { gt: new Date() },
      },
      data: {
        plan: p,
        priorHash: j.txHash,
        txHash: hash,
        attempts: { increment: 1 },
        note: 'Checking both signed hashes',
      },
    });
    if (!claim.count) throw new RuleError('Order changed or expired.');
  });
  try {
    if (
      Date.now() < expires(p) * 1000 &&
      (await broadcast(prepare(), raw, hash, expires(p) * 1000)) === hash
    )
      return { ok: true };
  } catch {}
  return { ok: false };
}
