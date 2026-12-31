import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { claimDispatch } from '@/server/agent-claim';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { processJob } from '@/server/agent-worker';
import type { NodeClient } from '@/server/agent-chain';
import type { AgentJob } from '@/generated/prisma/client';
import { keccak256 } from 'viem';

const { send, update } = vi.hoisted(() => ({ send: vi.fn(), update: vi.fn() }));
const pg = new PGlite();
beforeAll(async () => {
  for (const migration of [
    '1_ugly_agent',
    '2_agent_queue',
    '3_agent_missions',
    '4_agent_watch',
  ]) {
    await pg.exec(
      readFileSync(
        'prisma/migrations/20261230000' + migration + '/migration.sql',
        'utf8',
      ),
    );
  }
  await pg.exec(
    `INSERT INTO "AgentProfile" (address,actor,name,enabled,ceiling,"updatedAt") VALUES ('0x1111111111111111111111111111111111111111','admin','test',true,'0.002',now())`,
  );
}, 30000);
afterAll(async () => {
  await pg.close();
});
async function insert(j: AgentJob) {
  await pg.query(
    `INSERT INTO "AgentJob" (id,address,actor,plan,sealed,"txHash",status,note,starts,expires,"nextCheck","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,'',$8,$8::timestamp+interval '5 minutes',now(),$9)`,
    [
      j.id,
      j.address,
      j.actor,
      j.plan,
      j.sealed,
      j.txHash,
      j.status,
      j.starts,
      j.updatedAt,
    ],
  );
}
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
    $queryRaw: async (parts: TemplateStringsArray, ...args: unknown[]) => {
      const sql = parts.reduce((a, b, i) => a + '$' + i + b);
      return (await pg.query(sql, args)).rows;
    },
  }),
}));
vi.mock('@/server/agent-relay', async (original) => ({
  ...(await original<typeof import('@/server/agent-relay')>()),
  prepare: () => [],
  broadcast: send,
}));
vi.mock('@/server/agent-guard', () => ({
  open: (sealed: string) => (sealed === 'smaller' ? '0xabcd' : '0x1234'),
  binding: () => '',
  checkSigned: async (_plan: unknown, address: string, raw: string) =>
    raw === '0xabcd'
      ? keccak256('0xabcd')
      : address === '0x1111111111111111111111111111111111111111'
        ? keccak256('0x1234')
        : keccak256(address as `0x${string}`),
}));
vi.mock('@/server/agent-chain', async (original) => ({
  ...(await original<typeof import('@/server/agent-chain')>()),
  inspectDrop: async (_c: unknown, _a: string, p: { codeHash?: string }) => ({
    nonce: 1,
    codeHash: p.codeHash,
  }),
}));
vi.mock('@/server/agent-scout', async (original) => ({
  ...(await original<typeof import('@/server/agent-scout')>()),
  scout: async (_c: unknown, _a: string, target: string) => ({
    remaining: (_c as { supply?: number }).supply ?? 1,
    price: '0.0001',
    codeHash: target.startsWith('0x33') ? keccak256('0x12') : undefined,
  }),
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

it('rejects stopped, reassigned and repriced profiles even after authorization', async () => {
  const j = job();
  await insert(j);
  for (const change of ['enabled=false', "actor='other'", "ceiling='0.001'"]) {
    await pg.exec('UPDATE "AgentProfile" SET ' + change);
    await processJob(j, client);
    await pg.exec(
      `UPDATE "AgentProfile" SET enabled=true,actor='admin',ceiling='0.002'`,
    );
  }
  expect(send).not.toHaveBeenCalled();
  await pg.exec('DELETE FROM "AgentJob"');
});
it('checks the signed window, version, attempts, hash and cancellation', async () => {
  const j = job();
  await insert(j);
  for (const change of [
    { updatedAt: new Date(0) },
    { attempts: 1 },
    { txHash: 'other' },
    { actor: 'other' },
  ])
    expect(await claimDispatch({ ...j, ...change }, '0.002')).toBeNull();
  await pg.exec(`UPDATE "AgentJob" SET expires=now()-interval '1 hour'`);
  expect(await claimDispatch(j, '0.002')).toBeNull();
  await pg.exec(
    `UPDATE "AgentJob" SET expires=now()+interval '1 hour',status='cancelled'`,
  );
  expect(await claimDispatch(j, '0.002')).toBeNull();
  await pg.exec('DELETE FROM "AgentJob"');
});
it('defers a later nonce without consuming an attempt', async () => {
  const j = job();
  await insert(j);
  const prior = job();
  await insert({
    ...prior,
    txHash: 'earlier',
    starts: new Date(j.starts.getTime() - 300000),
    plan: { nonce: 0 },
    status: 'pending',
  });
  expect(await claimDispatch(j, '0.002')).toBeNull();
  expect(
    (await pg.query('SELECT attempts,note FROM "AgentJob" WHERE id=$1', [j.id]))
      .rows[0],
  ).toEqual({ attempts: 0, note: 'Waiting for previous receipt' });
  await pg.exec('DELETE FROM "AgentJob"');
});
it('requires one successful SQL claim across two runners for each of 100 mock orders', async () => {
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    send
      .mockClear()
      .mockImplementation((_nodes, _raw, hash, _deadline, mark) => {
        mark(Date.now());
        return hash;
      });
    for (let i = 0; i < 100; i++) {
      const j = job();
      await insert(j);
      await Promise.all([processJob(j, client), processJob(j, client)]);
      expect(send).toHaveBeenCalledTimes(i + 1);
      expect(update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            releasedAt: expect.any(Date),
            status: 'pending',
          }),
        }),
      );
      await pg.exec('DELETE FROM "AgentJob"');
    }
  } finally {
    log.mockRestore();
  }
}, 30000);

it('isolates 50 concurrent mock wallets across duplicate runners and a gas spike', async () => {
  const jobs = Array.from({ length: 50 }, (_, i) => ({
    ...job(),
    address: '0x' + (i + 1).toString(16).padStart(40, '0'),
    txHash: keccak256(
      ('0x' + (i + 1).toString(16).padStart(40, '0')) as `0x${string}`,
    ),
  }));
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    send
      .mockClear()
      .mockImplementation((_nodes, _raw, hash, _deadline, mark) => {
        mark(Date.now());
        return hash;
      });
    for (const j of jobs) {
      await pg.query(
        `INSERT INTO "AgentProfile" (address,actor,name,enabled,ceiling,"updatedAt") VALUES ($1,'admin','test',true,'0.002',now())`,
        [j.address],
      );
      await insert(j);
    }
    const spike = {
      getBlock: async () => ({
        ...(await client.getBlock()),
        baseFeePerGas: 999999999n,
      }),
    } as unknown as NodeClient;
    await Promise.all(jobs.map((j) => processJob(j, spike)));
    expect(send).not.toHaveBeenCalled();
    await Promise.all(
      jobs.flatMap((j) => [processJob(j, client), processJob(j, client)]),
    );
    expect(send).toHaveBeenCalledTimes(jobs.length);
    expect(
      (await pg.query('SELECT address FROM "AgentJob" WHERE attempts=1')).rows,
    ).toHaveLength(jobs.length);
  } finally {
    log.mockRestore();
    await pg.exec('DELETE FROM "AgentJob"');
  }
}, 30000);

it('commits one selected payload and hash even with competing claims', async () => {
  const j = job();
  await insert(j);
  const chosen = {
    plan: {
      ...(j.plan as object),
      quantity: 1,
    } as import('@/domain/agent').Plan,
    hash: keccak256('0xabcd'),
    sealed: 'small',
  };
  const results = await Promise.all([
    claimDispatch(j, '0.002', chosen),
    claimDispatch(j, '0.002'),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(results[0]).toMatchObject({
    attempts: 1,
    txHash: chosen.hash,
    plan: chosen.plan,
    sealed: 'small',
  });
  expect(await claimDispatch(j, '0.002')).toBeNull();
  await pg.exec('DELETE FROM "AgentJob"');
});
it('rehearses the smaller transaction and broadcasts it exactly once across runners', async () => {
  const j = job();
  j.plan = {
    ...(j.plan as object),
    contract: '0x3333333333333333333333333333333333333333',
    method: 'public',
    codeHash: keccak256('0x12'),
    quantity: 3,
    fallbackQuantity: 1,
  };
  j.sealed = 'test.smaller';
  await insert(j);
  const estimateGas = vi.fn(async ({ value }: { value: bigint }) => {
    if (value !== 100000000000000n) throw Error('sold');
    return 110000n;
  });
  const node = { ...client, estimateGas } as unknown as NodeClient;
  send.mockClear().mockImplementation((_nodes, _raw, hash, _deadline, mark) => {
    mark(Date.now());
    return hash;
  });
  await Promise.all([processJob(j, node), processJob(j, node)]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0].slice(1, 3)).toEqual([
    '0xabcd',
    keccak256('0xabcd'),
  ]);
  const [row] = (await pg.query('SELECT * FROM "AgentJob" WHERE id=$1', [j.id]))
    .rows as unknown as AgentJob[];
  expect(row).toMatchObject({
    sealed: 'smaller',
    txHash: keccak256('0xabcd'),
    plan: { quantity: 1 },
    attempts: 1,
  });
  expect(
    await claimDispatch(row, '0.002', {
      plan: row.plan as unknown as import('@/domain/agent').Plan,
      hash: j.txHash,
      sealed: 'test',
    }),
  ).toBeNull();
  await pg.exec('DELETE FROM "AgentJob"');
});

it('simulates both signed quantities together and never sends a smaller order to rescue a failed primary estimate', async () => {
  const j = job();
  j.plan = {
    ...(j.plan as object),
    contract: '0x3333333333333333333333333333333333333333',
    method: 'public',
    codeHash: keccak256('0x12'),
    quantity: 3,
    fallbackQuantity: 1,
  };
  j.sealed = 'test.smaller';
  await insert(j);
  send.mockClear();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const estimateGas = vi.fn(async ({ value }: { value: bigint }) => {
    if (value === 300000000000000n) await gate;
    return 110000n;
  });
  const node = { ...client, estimateGas } as unknown as NodeClient;
  const { validateAt } = await import('@/server/agent-validation');
  const { planFields, alternative, exactMint } = await import('@/domain/agent');
  const p = planFields.parse(j.plan),
    small = alternative(p)!;
  const address = j.address as `0x${string}`;
  const prepared = { tx: exactMint(p, address), hint: {} };
  const fallback = { plan: small, tx: exactMint(small, address) };
  const candidate = { client: node, host: 'local', floor: 0 };
  try {
    const result = validateAt(candidate, {}, address, p, prepared, fallback);
    expect(estimateGas).toHaveBeenCalledTimes(2);
    expect((await result).useSmall).toBe(true);
    const full = {
      ...client,
      supply: 3,
      estimateGas: async ({ value }: { value: bigint }) => {
        if (value === 300000000000000n) throw Error('primary unavailable');
        return 110000n;
      },
    } as unknown as NodeClient;
    await processJob(j, full);
    expect(send).not.toHaveBeenCalled();
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'armed',
          note: expect.stringMatching(/no new broadcast/),
        }),
      }),
    );
    await expect(
      validateAt(
        { ...candidate, floor: 30 },
        {},
        address,
        p,
        prepared,
        fallback,
      ),
    ).rejects.toThrow('Stale node');
  } finally {
    release();
    await pg.exec('DELETE FROM "AgentJob"');
  }
}, 5000);

it('keeps one atomic claim when both warm RPCs win on two worker replicas and honors a late stop', async () => {
  const { planFields, exactMint } = await import('@/domain/agent');
  const j = job();
  const plan = planFields.parse(j.plan);
  const peers = ['rpc-a', 'rpc-b'];
  const getBlock = vi.fn(async () => ({
    ...(await client.getBlock()),
    number: 42n,
  }));
  const prepared = {
    probes: peers.map((host, i) => ({ host, ms: i + 1, block: 42, ok: true })),
    clients: new Map(peers.map((host) => [host, { getBlock }])),
    hint: {},
    heat: { warmDbMs: 8 },
    tx: exactMint(plan, j.address as `0x${string}`),
    nodes: [],
    auth: Promise.resolve({ profile: { ceiling: '0.002' }, raw: '0x1234' }),
  } as unknown as NonNullable<Parameters<typeof processJob>[2]>;
  await insert(j);
  send.mockClear().mockImplementation((_nodes, _raw, hash, _deadline, mark) => {
    mark(Date.now());
    return hash;
  });
  try {
    await pg.exec('UPDATE "AgentProfile" SET enabled=false');
    await processJob(j, client, prepared);
    expect(send).not.toHaveBeenCalled();
    await pg.exec('UPDATE "AgentProfile" SET enabled=true');
    await Promise.all([
      processJob(j, client, prepared),
      processJob(j, client, prepared),
    ]);
    expect(getBlock).toHaveBeenCalledTimes(6);
    expect(send).toHaveBeenCalledTimes(1);
    const { timing } = update.mock.lastCall![0].data;
    expect(timing).toMatchObject({
      version: '8.1',
      warmDbMs: 8,
      usedFallback: false,
    });
    expect(timing.validations.map((v: { host: string }) => v.host)).toEqual(
      peers,
    );
  } finally {
    await pg.exec(
      'UPDATE "AgentProfile" SET enabled=true; DELETE FROM "AgentJob"',
    );
  }
});
