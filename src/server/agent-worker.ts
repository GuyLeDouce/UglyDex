import { raceDetails } from './agent-race';
import 'server-only';
import { closeUnsent } from './agent-gap';
import { claimDispatch } from './agent-claim';
import { broadcast, prepare, type Probe } from './agent-relay';
import { reconcileFees } from './agent-record';
import { patrol } from './agent-watch';
import { latencyCause } from '@/domain/agent72';
import { benchmarkHash } from './agent-scout';
import { candidates, firstValidation, validateAt } from './agent-validation';
import type { ValidationTrace } from '@/domain/agent';
import { missionNotices } from './agent-notices';
import {
  parseAbi,
  getAddress,
  keccak256,
  type Hash,
  decodeEventLog,
  erc721Abi,
  zeroAddress,
} from 'viem';
import type { AgentJob } from '@/generated/prisma/client';
import {
  planFields,
  alternative,
  dropHash,
  external,
  checkCost,
  exactMint,
  liveStates,
  expires,
} from '@/domain/agent';
import { binding, open, checkSigned } from './agent-guard';
import { sepoliaClient, RuleError, type NodeClient } from './agent-chain';
import { db } from './db';

const later = (ms: number) => new Date(Date.now() + ms);
async function transition(
  j: AgentJob,
  status: string,
  note: string,
  delay = 0,
  settlement?:
    | {
        gasWei: string;
        timing?: import('@/domain/agent').Timing;
        txHash: string;
        priorHash: string | null;
      }
    | { releasedAt: Date; timing?: import('@/domain/agent').Timing },
) {
  if (
    j.status === 'armed' &&
    j.attempts === 0 &&
    j.releasedAt == null &&
    (status === 'expired' || status === 'blocked')
  )
    return closeUnsent(j, status, note);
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
  const prior = j.timing as import('@/domain/agent').Timing | null;
  const evidence =
    prior?.checks && r.blockHash && r.transactionIndex != null
      ? {
          ...prior,
          race: await raceDetails(
            c,
            p.contract,
            j.address,
            p.starts,
            r.blockHash,
            r.transactionHash,
            Number(r.transactionIndex),
          ),
        }
      : undefined;
  if (evidence) Object.assign(settlement, { timing: evidence });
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
  let fallback:
    | {
        plan: import('@/domain/agent').Plan;
        tx: ReturnType<typeof exactMint>;
        raw: Hash;
        hash: Hash;
        sealed: string;
      }
    | undefined;
  try {
    checkCost(p, profile.ceiling);
    const [primary, secondary] = j.sealed.split('.');
    raw = open(primary, binding(p));
    const small = alternative(p);
    if (small && j.status === 'armed' && !j.attempts) {
      if (!secondary) throw Error();
      const signed = open(secondary, binding(small));
      fallback = {
        plan: small,
        tx: exactMint(small, address),
        raw: signed,
        hash: await checkSigned(small, address, signed),
        sealed: secondary,
      };
    }
    if ((await checkSigned(p, address, raw)) !== j.txHash) throw Error();
  } catch {
    await transition(j, 'blocked', 'Authorization invalid or over budget.');
    return null;
  }
  return { profile, raw, fallback };
}
function warm(j: AgentJob, c?: NodeClient) {
  // Never wait for a slow warmup. Missing hints use normal live discovery.
  const hint: { code?: Hash; prechecked?: boolean } = {};
  if (c) {
    const p = planFields.parse(j.plan);
    // Only this pinned non-upgradeable fixture has constant ERC721 support.
    // The bytecode, creator, proof, supply and gas are still checked live.
    if (p.codeHash === benchmarkHash)
      void c
        .readContract({
          address: p.contract,
          abi: parseAbi([
            'function supportsInterface(bytes4) view returns (bool)',
          ]),
          functionName: 'supportsInterface',
          args: ['0x80ac58cd'],
        })
        .then((ok) => {
          hint.prechecked = ok;
        })
        .catch(() => {});
    void c
      .getCode({ address: p.contract })
      .then((code) => {
        if (code && keccak256(code) === (p.codeHash ?? dropHash))
          hint.code = code;
      })
      .catch(() => {});
  }
  const signed = planFields.parse(j.plan);
  const tx = exactMint(signed, getAddress(j.address));
  const heat: { warmDbMs?: number } = {};
  const probes: Probe[] = [];
  const clients = new Map<string, NodeClient>();
  return {
    hint,
    heat,
    tx,
    probes,
    clients,
    nodes: prepare(undefined, (p) => {
      probes.push(p);
      if (c && p.ok) clients.set(p.host, sepoliaClient(p.host));
    }),
    auth: authorize(j).catch(() => null),
  };
}
// A connection can idle out between the initial probe and dispatch. Touch
// the DB pool and the selected transports again, without caching any decision.
function refresh(ready: ReturnType<typeof warm>) {
  const at = Date.now();
  void db().$queryRaw`SELECT 1`
    .then(() => {
      ready.heat.warmDbMs = Date.now() - at;
    })
    .catch(() => {});
  for (const { client } of candidates(ready.probes, ready.clients))
    void client.getChainId().catch(() => {});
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
  const { profile } = auth;
  let selected: typeof auth.fallback;
  let remaining: number | undefined;
  const nodes = ready ? candidates(prepared.probes, prepared.clients) : [];
  if (!nodes.length) nodes.push({ client: c, host: 'default', floor: 0 });
  const checkedAt = Date.now();
  const prechecked = !!(prepared.hint.code && prepared.hint.prechecked);
  const traces: ValidationTrace[] = [];
  let preferred = nodes[0].host;
  let checks: Record<string, number> = {};
  try {
    const { node, value, trace } = await firstValidation(
      nodes,
      traces,
      (node, times) =>
        validateAt(node, times, address, p, prepared, auth.fallback),
    );
    preferred = node.host;
    checks = { ...trace.checks };
    const { nonce, tx, gas, baseFee, timestamp } = value;
    remaining = value.remaining;
    selected = value.useSmall ? auth.fallback : undefined;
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
    if (timestamp >= expires(p) || now() >= expires(p)) {
      await transition(j, 'expired', 'Window closed.');
      return;
    }
    if (baseFee + tx.maxPriorityFeePerGas > tx.maxFeePerGas) {
      await transition(j, j.status, 'Gas above cap · waiting', 10000);
      return;
    }
    if (external(p) && gas === null) throw Error('Simulation unavailable');
  } catch (e) {
    console.warn('AGENT_VALIDATION_FAILURE', {
      validations: traces,
      kind: e instanceof RuleError ? 'rule' : 'network or simulation',
    });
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
  // Snapshot at decision time. Slower reads cannot mutate the stored record.
  const diagnostics = {
    version: '8.1',
    ...prepared.heat,
    ...(auth.fallback ? { signedFallback: auth.fallback.plan.quantity } : {}),
    usedFallback: !!selected,
    validations: traces.map((t) => ({
      ...t,
      checks: { ...t.checks },
      ms: t.state === 'pending' ? validatedAt - checkedAt : t.ms,
    })),
  };
  // Atomic dispatch boundary. Pause/cancel must win before the job is committed.
  if (now() >= expires(p)) return;
  const claim = await claimDispatch(j, profile.ceiling, selected);
  if (!claim) return;
  const claimedAt = Date.now();
  let firstSend: number | undefined;
  const release = () =>
    claim.releasedAt == null && firstSend !== undefined
      ? {
          releasedAt: new Date(firstSend),
          timing: {
            ...diagnostics,
            requested: p.quantity,
            ...(remaining === undefined ? {} : { remaining }),
            prechecked,
            wake: checkedAt - p.starts * 1000,
            slowest: latencyCause(
              checkedAt - p.starts * 1000,
              checks,
              claimedAt - validatedAt,
              firstSend - claimedAt,
            ),
            outlier: firstSend - p.starts * 1000 >= 75,
            probes: [...prepared.probes],
            preferred,
            checks,
            validation: validatedAt - checkedAt,
            claim: claimedAt - validatedAt,
            relayWait: firstSend - claimedAt,
          },
        }
      : undefined;
  try {
    const hash = await broadcast(
      prepared.nodes,
      selected?.raw ?? auth.raw,
      claim.txHash,
      expires(p) * 1000,
      (at) => {
        firstSend = at;
      },
    );
    const sentAt = firstSend ?? claimedAt;
    console.info('AGENT_TIMING', {
      ...diagnostics,
      nonce: p.nonce,
      quantity: selected?.plan.quantity ?? p.quantity,
      startLagMs: checkedAt - p.starts * 1000,
      validationMs: validatedAt - checkedAt,
      claimMs: claimedAt - validatedAt,
      relayWaitMs: sentAt - claimedAt,
      warmCode: !!prepared.hint.code,
      preferred,
      checks,
      probes: prepared.probes,
      providers: prepared.nodes.length,
      attempt: claim.attempts,
      sendLagMs: sentAt - p.starts * 1000,
      ackMs: Date.now() - sentAt,
    });
    if (hash === claim.txHash)
      await transition(
        claim,
        'pending',
        'Submitted · waiting for a receipt',
        3000,
        release(),
      );
  } catch {
    console.warn('AGENT_RELAY_FAILURE', {
      attempt: claim.attempts,
      started: firstSend !== undefined,
      providers: prepared.nodes.length,
    });
    // Never create a replacement signature. Reconcile by hash before any retry.
    await transition(
      claim,
      'broadcasting',
      'Checking submission before retry',
      Math.min(15000, 3000 * 2 ** j.attempts),
      release(),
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
    const ready = warm(j, c);
    if (wait > 1000) setTimeout(() => refresh(ready), wait - 750).unref();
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
