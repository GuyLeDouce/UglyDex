import 'server-only';
import { type Address, type Hash } from 'viem';
import {
  exactMint,
  external,
  type Plan,
  type ValidationTrace,
} from '@/domain/agent';
import { inspectDrop, RuleError, type NodeClient } from './agent-chain';
import { chooseOrder, scout, validateTerms } from './agent-scout';
import { fastest, type Probe } from './agent-relay';

type Candidate = { host: string; client: NodeClient; floor: number };
export function candidates(
  probes: Probe[],
  clients: Map<string, NodeClient>,
): Candidate[] {
  const pool = probes.filter((p) => p.ok && clients.has(p.host));
  const top = Math.max(...pool.map((p) => p.block));
  const result: Candidate[] = [];
  let available = pool.filter((p) => p.block === top);
  while (available.length && result.length < 2) {
    const host = fastest(available)!;
    result.push({ host, client: clients.get(host)!, floor: top });
    available = available.filter((p) => p.host !== host);
  }
  return result;
}

// Each candidate has its own client and read set. Only transport or stale
// responses can lose to a later result. A rule failure is itself a decision.
export async function firstValidation<T>(
  nodes: Candidate[],
  traces: ValidationTrace[],
  validate: (node: Candidate, checks: Record<string, number>) => Promise<T>,
) {
  const start = Date.now();
  const winner = await Promise.any(
    nodes.map(async (node) => {
      const trace: ValidationTrace = {
        host: node.host,
        checks: {},
        ms: 0,
        state: 'pending',
      };
      traces.push(trace);
      try {
        const value = await validate(node, trace.checks);
        trace.state = 'complete';
        return { node, value, trace };
      } catch (error) {
        if (error instanceof RuleError) {
          trace.state = 'rule';
          return { node, error, trace };
        }
        trace.state = 'unavailable';
        throw error;
      } finally {
        trace.ms = Date.now() - start;
      }
    }),
  );
  if ('error' in winner) throw winner.error;
  return winner;
}

type Mint = ReturnType<typeof exactMint>;
export async function validateAt(
  { client: c, floor }: Candidate,
  checks: Record<string, number>,
  address: Address,
  p: Plan,
  prepared: { tx: Mint; hint: { code?: Hash; prechecked?: boolean } },
  fallback?: { plan: Plan; tx: Mint },
) {
  const start = Date.now();
  function measure<T>(key: string, task: Promise<T>) {
    return task.finally(() => {
      checks[key] = Date.now() - start;
    });
  }
  const head = measure('head', c.getBlock({ blockTag: 'latest' }));
  const scanNow = measure(
    'terms',
    scout(
      c,
      address,
      p.contract,
      prepared.hint.code
        ? { ...prepared.hint, code: prepared.hint.code, head }
        : undefined,
    ),
  );
  // Start both estimates with the live reads. A failed estimate never selects
  // the other quantity. Only verified supply and wallet limits can do that.
  const estimate = (name: string, tx: Mint) =>
    measure(name, c.estimateGas({ account: address, ...tx })).catch(() => null);
  const primary = external(p)
    ? estimate('simulation', prepared.tx)
    : Promise.resolve(0n);
  const smaller = fallback
    ? estimate('fallbackSimulation', fallback.tx)
    : undefined;
  const [{ nonce, codeHash }, block, scan] = await Promise.all([
    measure(
      'walletAndCode',
      inspectDrop(c, address, p, external(p) ? scanNow : undefined),
    ),
    head,
    scanNow,
  ]);
  const age = Math.floor(Date.now() / 1000) - Number(block.timestamp);
  if (
    block.baseFeePerGas == null ||
    !Number.isFinite(age) ||
    age > 90 ||
    age < -15 ||
    (floor > 0 && !(Number(block.number) >= floor))
  )
    throw Error('Stale node');
  if (codeHash !== scan.codeHash)
    throw new RuleError('Contract code changed during validation.');
  if (!fallback) validateTerms(scan, p);
  const useSmall =
    !!fallback && chooseOrder(scan, p).quantity === fallback.plan.quantity;
  const tx = useSmall ? fallback!.tx : prepared.tx;
  const gas = await (useSmall ? smaller! : primary);
  // Keep nonce and gas-cap decisions even if an estimate reverted.
  if (gas !== null && gas > tx.gas)
    throw new RuleError('Estimated gas exceeds the signed limit.');
  return {
    nonce,
    remaining: scan.remaining,
    useSmall,
    tx,
    gas,
    timestamp: Number(block.timestamp),
    baseFee: block.baseFeePerGas,
  };
}
