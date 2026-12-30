import { expect, vi, it } from 'vitest';
import { processJob } from '@/server/agent-worker';
import { patrol } from '@/server/agent-watch';
import { type NodeClient } from '@/server/agent-chain';
import { type AgentJob } from '@/generated/prisma/client';
import { encodeEventTopics, erc721Abi, zeroAddress } from 'viem';
const { updateMany, scan, findMany } = vi.hoisted(() => ({
  updateMany: vi.fn(),
  scan: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock('@/server/db', () => ({
  db: () => ({
    agentJob: { findMany, updateMany },
    agentProfile: {
      findUnique: async () => ({
        enabled: true,
        actor: 'test',
        ceiling: '0.002',
      }),
    },
  }),
}));
vi.mock('@/server/agent-chain', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/agent-chain')>()),
  sepoliaClient: () => ({ getBlock: async () => ({ baseFeePerGas: 1n }) }),
  inspectDrop: async () => ({ nonce: 1 }),
}));
vi.mock('@/server/agent-scout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/agent-scout')>()),
  scout: scan,
}));
const address = '0x1111111111111111111111111111111111111111';
const contract = '0x2222222222222222222222222222222222222222';
const starts = Math.floor(Date.now() / 1000) + 7200;
const plan = {
  method: 'public',
  contract,
  codeHash: '0x' + '1'.repeat(64),
  fee: '0.1',
  price: '0',
  quantity: 1,
  budget: '0.002',
  starts,
  minutes: 5,
  nonce: 1,
  retries: 1,
  id: crypto.randomUUID(),
};
const job = {
  address,
  plan,
  id: plan.id,
  status: 'armed',
  actor: 'test',
  updatedAt: new Date(),
  starts: new Date(starts * 1000),
} as unknown as AgentJob;
it('blocks price changes without affecting a second armed job during an outage', async () => {
  findMany.mockResolvedValue([job, { ...job, id: 'second' }]);
  scan
    .mockResolvedValueOnce({ price: '0.001' })
    .mockRejectedValueOnce(Error('offline'));
  await patrol();
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ status: 'blocked', sealed: null }),
    }),
  );
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ id: 'second' }),
      data: {
        watch: 'RPC check unavailable',
        checkpoint: new Date((starts - 3600) * 1000),
      },
    }),
  );
});
it.each([true, false])(
  'records only the mined hash and actual gas when original wins = %s',
  async (original) => {
    const priorHash = '0x' + '3'.repeat(64),
      txHash = '0x' + '4'.repeat(64);
    const winner = original ? priorHash : txHash;
    const request = vi.fn(async ({ params }) =>
      params[0] !== winner
        ? null
        : {
            transactionHash: winner,
            blockNumber: '0x1234',
            gasUsed: '0x10',
            effectiveGasPrice: '0x2',
            status: '0x1',
            logs: [
              {
                address: contract,
                data: '0x',
                topics: encodeEventTopics({
                  abi: erc721Abi,
                  eventName: 'Transfer',
                  args: { from: zeroAddress, to: address, tokenId: 1n },
                }),
              },
            ],
          },
    );
    await processJob({ ...job, priorHash, txHash, status: 'pending' }, {
      request,
    } as unknown as NodeClient);
    expect(updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'minted',
          gasWei: '32',
          txHash: winner,
          priorHash: original ? txHash : priorHash,
        }),
      }),
    );
  },
);
