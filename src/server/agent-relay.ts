import 'server-only';
import { createPublicClient, http, keccak256, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { rpcUrls } from './agent-chain';

export type Relay = {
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
    return {
      getChainId: () => probe.getChainId(),
      healthy: async () => {
        const block = await probe.getBlock({ blockTag: 'latest' });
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
export function prepare(nodes = relays()) {
  return nodes.map(async (node) => {
    try {
      const [chain, healthy] = await Promise.all([
        node.getChainId(),
        node.healthy?.() ?? true,
      ]);
      return chain === sepolia.id && healthy ? node : null;
    } catch {
      return null;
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
