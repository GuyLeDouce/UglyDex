import { expect, it, vi } from 'vitest';
import { processJob } from '@/server/agent-worker';
import type { NodeClient } from '@/server/agent-chain';
import type { AgentJob } from '@/generated/prisma/client';
import { keccak256 } from 'viem';

const { claim, send, lock, update } = vi.hoisted(() => ({
  claim: vi.fn(),
  send: vi.fn(),
  lock: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/server/db', () => ({
  db: () => ({
    agentProfile: {
      findUnique: async () => ({
        actor: 'admin',
        enabled: true,
        ceiling: '0.002',
      }),
    },
    agentJob: { updateMany: update },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) =>
      run({
        $queryRaw: lock,
        agentJob: { findFirst: async () => null, updateManyAndReturn: claim },
      }),
  }),
}));
vi.mock('@/server/agent-relay', () => ({ prepare: () => [], broadcast: send }));
vi.mock('@/server/agent-guard', () => ({
  open: () => '0x1234',
  binding: () => '',
  checkSigned: async () => keccak256('0x1234'),
}));
vi.mock('@/server/agent-chain', async (original) => ({
  ...(await original<typeof import('@/server/agent-chain')>()),
  inspectDrop: async () => ({ nonce: 1 }),
}));
vi.mock('@/server/agent-scout', () => ({
  scout: async () => ({}),
  validateTerms: () => {},
}));
const client = {
  getBlock: async () => ({
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
    baseFeePerGas: 1n,
  }),
} as unknown as NodeClient;
function job() {
  const starts = Math.floor(Date.now() / 1000),
    id = crypto.randomUUID();
  return {
    id,
    address: '0x1111111111111111111111111111111111111111',
    actor: 'admin',
    status: 'armed',
    sealed: 'test',
    txHash: keccak256('0x1234'),
    attempts: 0,
    updatedAt: new Date(),
    starts: new Date(starts * 1000),
    plan: {
      id,
      starts,
      minutes: 5,
      nonce: 1,
      fee: '0.1',
      budget: '0.002',
      quantity: 1,
      price: '0.0001',
      retries: 2,
      contract: '0x2222222222222222222222222222222222222222',
    },
  } as unknown as AgentJob;
}
const profile = { actor: 'admin', enabled: true, ceiling: '0.002' };
it('suppresses dispatch if stopped, reassigned or repriced after authorization', async () => {
  for (const change of [
    { enabled: false },
    { actor: 'other' },
    { ceiling: '0.001' },
  ]) {
    lock.mockResolvedValueOnce([{ ...profile, ...change }]);
    await processJob(job(), client);
  }
  expect(claim).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
it('requires one successful atomic claim across two runners for each of 100 mock orders', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    lock.mockResolvedValue([profile]);
    const seen = new Set<string>();
    claim.mockImplementation(({ where }) => {
      expect(where.status).toBe('armed');
      expect(where.attempts).toBe(0);
      expect(where.updatedAt).toBeInstanceOf(Date);
      if (seen.has(where.id)) return [];
      seen.add(where.id);
      return [{ ...where, status: 'broadcasting' }];
    });
    send.mockResolvedValue(keccak256('0x1234'));
    for (let i = 0; i < 100; i++) {
      const j = job();
      await Promise.all([processJob(j, client), processJob(j, client)]);
    }
    expect(send).toHaveBeenCalledTimes(100);
    expect(seen.size).toBe(100);
  } finally {
    log.mockRestore();
  }
});
