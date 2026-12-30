import 'server-only';
import { broadcast, prepare } from './agent-relay';
import { reconcileFees } from './agent-record';
import { patrol } from './agent-watch';
import { scout, validateTerms } from './agent-scout';
import { missionNotices } from './agent-notices';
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
  external,
  checkCost,
  exactMint,
  liveStates,
  expires,
} from '@/domain/agent';
import { binding, open, checkSigned } from './agent-guard';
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
  settlement?: { gasWei: string; txHash: string; priorHash: string | null },
) {
  const active = liveStates.includes(status);
  return db().agentJob.updateMany({
    where: { id: j.id, status: j.status, updatedAt: j.updatedAt },
    data: {
      ...settlement,
      status,
      note,
      nextCheck: later(delay),
      ...(!active || status === 'pending' ? { sealed: null } : {}),
    },
  });
}
async function receipt(j: AgentJob, c: NodeClient) {
  let r = await c.request({
    method: 'eth_getTransactionReceipt',
    params: [j.txHash as Hash],
  });
  if (!r && j.priorHash)
    r = await c.request({
      method: 'eth_getTransactionReceipt',
      params: [j.priorHash as Hash],
    });
  if (!r) return false;
  const settlement = {
    gasWei: (BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice)).toString(),
    txHash: r.transactionHash,
    priorHash: r.transactionHash === j.txHash ? j.priorHash : j.txHash,
  };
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
      0,
      settlement,
    );
  else if (count !== p.quantity)
    await transition(
      j,
      'review',
      'Receipt received. Verify the transfer logs.',
      0,
      settlement,
    );
  else
    await transition(
      j,
      'minted',
      count + ' minted · block ' + Number(r.blockNumber),
      0,
      settlement,
    );
  return true;
}
async function authorize(j: AgentJob) {
  const p = planFields.parse(j.plan),
    address = getAddress(j.address);
  const profile = await db().agentProfile.findUnique({
    where: { address: j.address },
  });
  if (!profile?.enabled || profile.actor !== j.actor || !j.sealed) {
    await transition(j, 'cancelled', 'Agent paused.');
    return null;
  }
  let raw: Hash;
  try {
    checkCost(p, profile.ceiling);
    raw = open(j.sealed, binding(p));
    if ((await checkSigned(p, address, raw)) !== j.txHash) throw Error();
  } catch {
    await transition(j, 'blocked', 'Authorization invalid or over budget.');
    return null;
  }
  return { profile, raw };
}
function warm(j: AgentJob) {
  return { nodes: prepare(), auth: authorize(j).catch(() => null) };
}
export async function processJob(
  j: AgentJob,
  c: NodeClient,
  ready?: ReturnType<typeof warm>,
) {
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
  const prepared = ready ?? warm(j);
  const auth = await prepared.auth;
  if (!auth) return;
  const { profile, raw } = auth;
  const checkedAt = Date.now();
  try {
    const tx = exactMint(p, address);
    const [{ nonce }, block, simulated, scan] = await Promise.all([
      inspectDrop(c, address, p),
      c.getBlock({ blockTag: 'latest' }),
      external(p)
        ? c.estimateGas({ account: address, ...tx }).catch(() => null)
        : 0n,
      scout(c, address, p.contract),
    ]);
    validateTerms(scan, p);
    if (block.baseFeePerGas == null || Number(block.timestamp) < now() - 90)
      throw Error('Stale node');
    if (nonce !== p.nonce) {
      if (j.attempts > 0 && nonce > p.nonce) {
        if (!(await receipt(j, c)))
          await transition(
            j,
            'pending',
            'Nonce advanced · reconciling signed hash',
            5000,
          );
        return;
      }
      if (!(await receipt(j, c)))
        await transition(
          j,
          'blocked',
          'Wallet nonce changed. Check history and sign a new order.',
        );
      return;
    }
    // The pinned field contract checks the window inside the inclusion block.
    // External drops must first succeed in simulation against current chain state.
    if (Number(block.timestamp) >= expires(p) || now() >= expires(p)) {
      await transition(j, 'expired', 'Window closed.');
      return;
    }
    if (
      (block.baseFeePerGas ?? 0n) + tx.maxPriorityFeePerGas >
      tx.maxFeePerGas
    ) {
      await transition(j, j.status, 'Gas above cap · waiting', 10000);
      return;
    }
    if (external(p)) {
      if (simulated === null) throw Error('Simulation unavailable');
      if (simulated > tx.gas)
        throw new RuleError('Estimated gas exceeds the signed limit.');
    }
  } catch (e) {
    if (
      e instanceof RuleError &&
      !e.message.startsWith('Payment cannot be verified')
    )
      await transition(j, 'blocked', e.message);
    else
      await transition(
        j,
        j.status,
        'Simulation or network check failed · no new broadcast',
        2500,
      );
    return;
  }
  const validatedAt = Date.now();
  // Atomic dispatch boundary. Pause/cancel must win before the job is committed.
  const claim = await db().$transaction(async (tx) => {
    const [config] = await tx.$queryRaw<
      { enabled: boolean; ceiling: string; actor: string }[]
    >`SELECT "enabled","ceiling","actor" FROM "AgentProfile" WHERE "address"=${j.address} FOR UPDATE`;
    if (
      !config?.enabled ||
      config.actor !== j.actor ||
      config.ceiling !== profile.ceiling ||
      now() >= expires(p)
    )
      return null;
    if (
      await tx.agentJob.findFirst({
        where: {
          address: j.address,
          starts: { lt: j.starts },
          status: { in: liveStates },
        },
        select: { id: true },
      })
    ) {
      await tx.agentJob.updateMany({
        where: { id: j.id, status: j.status, updatedAt: j.updatedAt },
        data: { note: 'Waiting for previous receipt', nextCheck: later(1500) },
      });
      return null;
    }
    const [claimed] = await tx.agentJob.updateManyAndReturn({
      where: {
        id: j.id,
        status: j.status,
        updatedAt: j.updatedAt,
        attempts: j.attempts,
        txHash: j.txHash,
        actor: j.actor,
        starts: { lte: new Date() },
        expires: { gt: new Date() },
      },
      data: {
        status: 'broadcasting',
        note: 'Signed transaction released for submission',
        attempts: { increment: 1 },
        ...(j.attempts === 0 ? { releasedAt: new Date() } : {}),
        nextCheck: later(30000),
      },
    });
    return claimed ?? null;
  });
  if (!claim) return;
  try {
    const sentAt = Date.now();
    const hash = await broadcast(
      prepared.nodes,
      raw,
      j.txHash,
      expires(p) * 1000,
    );
    console.info('AGENT_TIMING', {
      startLagMs: checkedAt - p.starts * 1000,
      validationMs: validatedAt - checkedAt,
      claimMs: sentAt - validatedAt,
      sendLagMs: sentAt - p.starts * 1000,
      ackMs: Date.now() - sentAt,
    });
    if (hash === j.txHash)
      await transition(
        claim,
        'pending',
        'Submitted · waiting for a receipt',
        3000,
      );
  } catch {
    // Never create a replacement signature. Reconcile by hash before any retry.
    await transition(
      claim,
      'broadcasting',
      'Checking submission before retry',
      Math.min(15000, 3000 * 2 ** j.attempts),
    );
  }
}
// Warm the Sepolia RPC connection and wake at the exact second, without
// holding locks or trusting stale job state. The dispatch CAS still runs.
const waking = new Set<string>();
async function schedule(j: AgentJob, c: NodeClient) {
  const wait = j.starts.getTime() - Date.now();
  if (wait > 5000 && j.status === 'armed') return;
  if (wait > 0 && j.status === 'armed') {
    if (waking.has(j.id)) return;
    waking.add(j.id);
    // Only warm immutable authorization and connections. Every release still
    // rechecks the live chain and locks the profile and versioned job.
    const ready = warm(j);
    const wake = () => {
      const left = j.starts.getTime() - Date.now();
      if (left > 0) {
        setTimeout(wake, Math.min(left, 5000)).unref();
        return;
      }
      void processJob(j, c, ready)
        .catch(() => console.error('AGENT_WAKE_FAILED'))
        .finally(() => waking.delete(j.id));
    };
    wake();
    return;
  }
  if (!waking.has(j.id)) await processJob(j, c);
}
let running = false;
export async function tick() {
  if (running) return;
  running = true;
  try {
    const jobs = await db().agentJob.findMany({
      where: { status: { in: liveStates }, nextCheck: { lte: new Date() } },
      orderBy: { nextCheck: 'asc' },
      take: 30,
    });
    if (!jobs.length) return;
    const c = sepoliaClient();
    await Promise.all(
      jobs.map(async (j) => {
        try {
          await schedule(j, c);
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
  }, 1500);
  g.uglyAgentTimer.unref();
  setInterval(() => {
    void reconcileFees().catch(() =>
      console.error('AGENT_RECEIPTS_UNAVAILABLE'),
    );
  }, 120000).unref();
  setInterval(() => {
    void patrol().catch(() => console.error('AGENT_WATCH_FAILED'));
  }, 3000).unref();
  if (process.env.AGENT_DISCORD_BOT_TOKEN)
    setInterval(() => {
      void missionNotices().catch(() => console.error('AGENT_ALERT_FAILED'));
    }, 15000).unref();
}
