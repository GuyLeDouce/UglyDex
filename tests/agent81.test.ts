import { expect, it, vi } from 'vitest';
import { candidates, firstValidation } from '@/server/agent-validation';
import {
  sepoliaClient,
  RuleError,
  type NodeClient,
} from '@/server/agent-chain';
import type { ValidationTrace } from '@/domain/agent';

const nodes = ['a', 'b'].map((host) => ({
  host,
  client: {} as NodeClient,
  floor: 9,
}));
it('races at most two distinct healthy hosts on the highest warm block', () => {
  const clients = new Map(
    ['a', 'b', 'c', 'd', 'e'].map((host) => [host, {} as NodeClient]),
  );
  const probes = ['a', 'a', 'b', 'c', 'd', 'e'].map((host, i) => ({
    host,
    ms: i,
    block: host === 'a' ? 8 : 9,
    ok: host !== 'b',
  }));
  expect(candidates(probes, clients).map((n) => n.host)).toEqual(['c', 'd']);
  expect(candidates([], clients)).toEqual([]);
  expect(() => sepoliaClient('unconfigured.invalid')).toThrow(
    'Unknown Sepolia RPC',
  );
  const pinned = sepoliaClient('sepolia.drpc.org');
  expect(pinned.transport.transports).toHaveLength(1);
});
it('keeps the first complete read set together and ignores a late result', async () => {
  let resume!: () => void;
  const pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const traces: ValidationTrace[] = [];
  const dispatch = vi.fn();
  const result = await firstValidation(
    nodes,
    traces,
    async ({ host }, checks) => {
      if (host === 'a') await pause;
      checks[host] = 1;
      return { host, nonce: host === 'a' ? 11 : 10 };
    },
  ).then((winner) => {
    dispatch();
    return winner;
  });
  expect(result.node.host).toBe('b');
  expect(result.value).toEqual({ host: 'b', nonce: 10 });
  expect(result.trace.checks).toEqual({ b: 1 });
  expect(traces[0].state).toBe('pending');
  resume();
  await Promise.resolve();
  expect(dispatch).toHaveBeenCalledTimes(1);
});
it('allows another provider after transport failure and fails closed on a rule violation', async () => {
  const traces: ValidationTrace[] = [];
  const ok = await firstValidation(nodes, traces, async ({ host }) => {
    if (host === 'a') throw Error('timeout');
    return 7;
  });
  expect(ok.value).toBe(7);
  expect(traces.map((t) => t.state)).toEqual(['unavailable', 'complete']);
  await expect(
    firstValidation(nodes, [], async ({ host }) => {
      if (host === 'a') throw new RuleError('Invalid proof');
      return 7;
    }),
  ).rejects.toThrow('Invalid proof');
  await expect(
    firstValidation(nodes, [], async () => {
      throw Error('offline');
    }),
  ).rejects.toBeInstanceOf(AggregateError);
});
