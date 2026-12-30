import 'server-only';
import {
  getAddress,
  type Hash,
  decodeEventLog,
  erc721Abi,
  zeroAddress,
} from 'viem';
import type { AgentJob } from '@/generated/prisma/client';
import {
  planFields,
  checkCost,
  exactMint,
  liveStates,
  expires,
} from '@/domain/agent';
import { open, checkSigned } from './agent-guard';
import {
  sepoliaClient,
  inspectDrop,
  RuleError,
  type NodeClient,
} from './agent-chain';
import { db } from './db';

const later = (ms: number) => new Date(Date.now() + ms);
async function transition(
  j: AgentJob,
  status: string,
  note: string,
  delay = 0,
) {
  const active = liveStates.includes(status);
  return db().agentJob.updateMany({
    where: { id: j.id, status: j.status, updatedAt: j.updatedAt },
    data: {
      status,
      note,
      nextCheck: later(delay),
      ...(!active || status === 'pending' ? { sealed: null } : {}),
    },
  });
}
async function receipt(j: AgentJob, c: NodeClient) {
  const r = await c.request({
    method: 'eth_getTransactionReceipt',
    params: [j.txHash as Hash],
  });
  if (!r) return false;
  const p = planFields.parse(j.plan);
  const count = r.logs.filter((l) => {
    if (l.address.toLowerCase() !== p.contract.toLowerCase()) return false;
    try {
      const { args } = decodeEventLog({
        eventName: 'Transfer',
        abi: erc721Abi,
        data: l.data,
        topics: l.topics,
      });
      return args.from === zeroAddress && args.to.toLowerCase() === j.address;
    } catch {
      return false;
    }
  }).length;
  if (r.status !== '0x1')
    await transition(
      j,
      'reverted',
      'Reverted on Sepolia. Gas may have been charged.',
    );
  else if (count !== p.quantity)
    await transition(
      j,
      'review',
      'Receipt received. Verify the transfer logs.',
    );
  else
    await transition(
      j,
      'minted',
      count + ' minted · block ' + Number(r.blockNumber),
    );
  return true;
}
export async function processJob(j: AgentJob, c: NodeClient) {
  const p = planFields.parse(j.plan);
  const address = getAddress(j.address);
  const now = () => Math.floor(Date.now() / 1000);
  if (j.status !== 'armed') {
    if (await receipt(j, c)) return;
    const pending = await c.request({
      method: 'eth_getTransactionByHash',
      params: [j.txHash as Hash],
    });
    if (pending || j.status === 'pending') {
      if (now() > expires(p) + 3600)
        await transition(
          j,
          'review',
          'No receipt yet. Check the transaction before retrying.',
        );
      else
        await transition(
          j,
          'pending',
          'Submitted · waiting for a receipt',
          12000,
        );
      return;
    }
    if (j.attempts > p.retries) {
      await transition(
        j,
        'pending',
        'Submission uncertain · checking the signed hash',
        15000,
      );
      return;
    }
  }
  if (now() >= expires(p)) {
    await transition(j, 'expired', 'Window closed. No further submissions.');
    return;
  }
  if (now() < p.starts) return;
  const profile = await db().agentProfile.findUnique({
    where: { address: j.address },
  });
  if (!profile?.enabled || profile.actor !== j.actor || !j.sealed) {
    await transition(j, 'cancelled', 'Agent paused.');
    return;
  }
  let raw: Hash;
  try {
    checkCost(p, profile.ceiling);
    raw = open(j.sealed, j.id);
    if ((await checkSigned(p, address, raw)) !== j.txHash) throw Error();
  } catch {
    await transition(j, 'blocked', 'Authorization invalid or over budget.');
    return;
  }
  try {
    const { nonce } = await inspectDrop(c, address, p);
    if (nonce !== p.nonce) {
      if (!(await receipt(j, c)))
        await transition(
          j,
          'blocked',
          'Wallet nonce changed. Check history and sign a new order.',
        );
      return;
    }
    const block = await c.getBlock({ blockTag: 'latest' });
    if (Number(block.timestamp) < p.starts) {
      await transition(
        j,
        j.status,
        'Waiting for the first eligible block.',
        3000,
      );
      return;
    }
    if (Number(block.timestamp) >= expires(p) || now() >= expires(p)) {
      await transition(j, 'expired', 'Window closed.');
      return;
    }
    const tx = exactMint(p, address);
    if (
      (block.baseFeePerGas ?? 0n) + tx.maxPriorityFeePerGas >
      tx.maxFeePerGas
    ) {
      await transition(j, j.status, 'Gas above cap · waiting', 10000);
      return;
    }
    const gas = await c.estimateGas({ account: address, ...tx });
    if (gas > tx.gas)
      throw new RuleError('Estimated gas exceeds the signed limit.');
  } catch (e) {
    if (e instanceof RuleError) await transition(j, 'blocked', e.message);
    else
      await transition(
        j,
        j.status,
        'Preflight unavailable · no new broadcast',
        12000,
      );
    return;
  }
  // Atomic dispatch boundary. Pause/cancel must win before the job is committed.
  const claim = await db().$transaction(async (tx) => {
    const [config] = await tx.$queryRaw<
      { enabled: boolean; ceiling: string }[]
    >`SELECT "enabled","ceiling" FROM "AgentProfile" WHERE "address"=${j.address} FOR UPDATE`;
    if (
      !config?.enabled ||
      config.ceiling !== profile.ceiling ||
      now() >= expires(p)
    )
      return null;
    const result = await tx.agentJob.updateMany({
      where: {
        id: j.id,
        status: j.status,
        updatedAt: j.updatedAt,
        attempts: j.attempts,
        expires: { gt: new Date() },
      },
      data: {
        status: 'broadcasting',
        note: 'Signed transaction released for submission',
        attempts: { increment: 1 },
        nextCheck: later(30000),
      },
    });
    if (!result.count) return null;
    return tx.agentJob.findUnique({ where: { id: j.id } });
  });
  if (!claim) return;
  try {
    const hash = await c.sendRawTransaction({ serializedTransaction: raw });
    if (hash === j.txHash)
      await transition(
        claim,
        'pending',
        'Submitted · waiting for a receipt',
        6000,
      );
  } catch {
    // Never create a replacement signature. Reconcile by hash before any retry.
    await transition(
      claim,
      'broadcasting',
      'Checking submission before retry',
      15000,
    );
  }
}
let running = false;
export async function tick() {
  if (running) return;
  running = true;
  try {
    const jobs = await db().agentJob.findMany({
      where: { status: { in: liveStates }, nextCheck: { lte: new Date() } },
      orderBy: { nextCheck: 'asc' },
      take: 5,
    });
    if (!jobs.length) return;
    const c = sepoliaClient();
    await Promise.all(
      jobs.map(async (j) => {
        try {
          await processJob(j, c);
        } catch {
          if (j.status === 'armed' && j.expires <= new Date())
            await transition(j, 'expired', 'Window closed.');
          else
            await transition(
              j,
              j.status,
              'Network unavailable · retrying checks',
              15000,
            );
        }
      }),
    );
  } finally {
    running = false;
  }
}
export function startAgent() {
  const g = globalThis as typeof globalThis & {
    uglyAgentTimer?: NodeJS.Timeout;
  };
  if (g.uglyAgentTimer) return;
  g.uglyAgentTimer = setInterval(() => {
    void tick().catch(() => console.error('AGENT_SCHEDULER_UNAVAILABLE'));
  }, 3000);
  g.uglyAgentTimer.unref();
}
