import 'server-only';
import { createPublicClient, http, keccak256, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { rpcUrls } from './agent-chain';

export type Probe = {
  host: string;
  ms: number;
  block: number;
  score?: number;
  ok: boolean;
};
// Process-local, bounded by configured hosts. Current health and height
// always take precedence over historical latency.
const history = new Map<string, { ms: number; at: number }>();
export function sample(p: Probe, now = Date.now()) {
  const old = history.get(p.host);
  const value = p.ok ? p.ms : 4200;
  const ms =
    old && now - old.at < 1800000 ? old.ms * 0.65 + value * 0.35 : value;
  history.set(p.host, { ms, at: now });
  return { ...p, score: Math.round(ms) };
}
export function fastest(probes: Probe[]) {
  return probes
    .filter((p) => p.ok)
    .sort(
      (a, b) =>
        b.block - a.block ||
        (a.score ?? a.ms) + a.ms - (b.score ?? b.ms) - b.ms,
    )[0]?.host;
}
export type Relay = {
  host?: string;
  height?: () => number;
  getChainId: () => Promise<number>;
  healthy?: () => Promise<boolean>;
  send: (raw: Hex) => Promise<Hex>;
};
export function relays(): Relay[] {
  return rpcUrls().map((url) => {
    const c = createPublicClient({
      chain: sepolia,
      ccipRead: false,
      cacheTime: 0,
      transport: http(url, { timeout: 2400, retryCount: 0 }),
    });
    // Batch the probe during the five-second warmup. Never batch a signed send.
    const probe = createPublicClient({
      chain: sepolia,
      ccipRead: false,
      cacheTime: 0,
      transport: http(url, { batch: true, timeout: 4200, retryCount: 0 }),
    });
    let height = 0;
    return {
      host: new URL(url).hostname,
      height: () => height,
      getChainId: () => probe.getChainId(),
      healthy: async () => {
        const block = await probe.getBlock({ blockTag: 'latest' });
        height = Number(block.number);
        const age = Date.now() / 1000 - Number(block.timestamp);
        return age <= 90 && age >= -15 && block.baseFeePerGas != null;
      },
      send: (raw) =>
        c.request(
          { method: 'eth_sendRawTransaction', params: [raw] },
          { retryCount: 0 },
        ),
    };
  });
}
export function prepare(nodes = relays(), report?: (p: Probe) => void) {
  return nodes.map(async (node) => {
    const start = performance.now();
    let ok = false;
    try {
      const [chain, healthy] = await Promise.all([
        node.getChainId(),
        node.healthy?.() ?? true,
      ]);
      ok = chain === sepolia.id && healthy;
      return ok ? node : null;
    } catch {
      return null;
    } finally {
      if (node.host)
        report?.(
          sample({
            host: node.host,
            ms: Math.round(performance.now() - start),
            block: node.height?.() ?? 0,
            ok,
          }),
        );
    }
  });
}
export async function broadcast(
  nodes: ReturnType<typeof prepare>,
  raw: Hex,
  expected: string,
  deadline: number,
  onFirstSend?: (at: number) => void,
) {
  if (keccak256(raw) !== expected) throw Error('Wrong transaction');
  let started = false;
  return Promise.any(
    nodes.map(async (ready) => {
      const node = await ready;
      if (!node || Date.now() >= deadline) throw Error('Relay unavailable');
      if (!started) {
        started = true;
        onFirstSend?.(Date.now());
      }
      const hash = await node.send(raw);
      if (hash !== expected) throw Error('Wrong receipt hash');
      return hash;
    }),
  );
}
