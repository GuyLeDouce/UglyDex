import 'server-only';
import { createPublicClient, http, keccak256, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { rpcUrls } from './agent-chain';

export type Relay = {
  getChainId: () => Promise<number>;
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
    return {
      getChainId: () => c.getChainId(),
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
      return (await node.getChainId()) === sepolia.id ? node : null;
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
