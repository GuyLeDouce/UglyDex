import 'server-only';
import { closeUnsent } from './agent-gap';
import { getAddress } from 'viem';
import { db } from './db';
import { checkpoint } from '@/domain/mission';
import { planFields, exactMint, checkCost } from '@/domain/agent';
import { inspectDrop, sepoliaClient, RuleError } from './agent-chain';
import { scout, chooseOrder, rehearse } from './agent-scout';

let checking = false;
export async function patrol() {
  if (checking) return;
  checking = true;
  try {
    const jobs = await db().agentJob.findMany({
      where: {
        status: 'armed',
        checkpoint: { lte: new Date() },
        starts: { gt: new Date(Date.now() + 8000) },
      },
      orderBy: { checkpoint: 'asc' },
      take: 5,
    });
    await Promise.allSettled(
      jobs.map(async (j) => {
        const c = sepoliaClient(),
          a = getAddress(j.address),
          p = planFields.parse(j.plan);
        let watch = 'Watch clear',
          blocked = false;
        try {
          const [s, verified, block, profile] = await Promise.all([
            scout(c, a, p.contract),
            inspectDrop(c, a, p),
            c.getBlock(),
            db().agentProfile.findUnique({ where: { address: j.address } }),
          ]);
          if (block.baseFeePerGas == null) throw Error('Missing base fee');
          if (!profile?.enabled || profile.actor !== j.actor) return;
          checkCost(p, profile.ceiling);
          const selected = chooseOrder(s, p);
          if (verified.nonce > p.nonce)
            throw new RuleError('Wallet nonce already used.');
          const tx = exactMint(p, a);
          if (
            (block.baseFeePerGas ?? 0n) + tx.maxPriorityFeePerGas >
            tx.maxFeePerGas
          )
            watch = 'Gas above signed cap';
          else if (p.starts * 1000 - Date.now() <= 601000) {
            const r = await rehearse(
              c,
              a,
              selected,
              p.nonce,
              verified.codeHash,
              false,
              undefined,
              selected,
            );
            watch = r.projected
              ? 'Projected simulation only'
              : r.shifted
                ? 'Field rehearsal passed'
                : 'Simulation passed';
          }
          if (
            (block.baseFeePerGas ?? 0n) + tx.maxPriorityFeePerGas <=
              tx.maxFeePerGas &&
            ((block.baseFeePerGas ?? 0n) + tx.maxPriorityFeePerGas) * 10n >=
              tx.maxFeePerGas * 9n
          )
            watch += ' · gas near cap';
          if (s.remaining !== undefined && s.remaining <= p.quantity + 2)
            watch += ' · low supply';
          if (selected !== p)
            watch += ' · fallback available ×' + selected.quantity;
        } catch (e) {
          watch = e instanceof RuleError ? e.message : 'RPC check unavailable';
          blocked =
            e instanceof RuleError &&
            /price changed|changed contract|Proof does not|Sold out|eligibility changed|Sale window|Wallet limit|nonce already|Insufficient supply|delegated execution/i.test(
              watch,
            );
        }
        if (Date.now() >= j.starts.getTime() - 6000) return;
        if (blocked && j.attempts === 0 && j.releasedAt == null) {
          await closeUnsent(j, 'blocked', watch, watch);
          return;
        }
        const next = checkpoint(j.starts.getTime());
        await db().agentJob.updateMany({
          where: { id: j.id, status: 'armed', updatedAt: j.updatedAt },
          data: {
            checkpoint: blocked ? null : next,
            watch,
            ...(blocked
              ? { status: 'blocked', sealed: null, note: watch }
              : {}),
          },
        });
      }),
    );
  } finally {
    checking = false;
  }
}
