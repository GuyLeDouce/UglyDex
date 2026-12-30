import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { numberToHex, zeroAddress, type Address } from 'viem';
import { POST } from '@/app/api/admin/recognition/snapshot/route';
import { FIRST_CUTOFF } from '@/domain/recognition';
import type { RecognitionSnapshot } from '@/domain/recognition-snapshot';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { register } from '@/instrumentation';
import { validateContract } from '@/integrations/blockchain';
import { adminActor } from '@/server/admin';
import { recognitionOwner } from '@/server/recognition-access';
import { rateLimit, requireOrigin } from '@/server/auth';
import { log } from '@/server/log';
import {
  recognitionSnapshot,
  scheduleRecognitionSnapshot,
} from '@/server/recognition-snapshot';

const startAgent = vi.hoisted(() => vi.fn());
vi.mock('@/server/agent-worker', () => ({ startAgent }));
const audit = vi.hoisted(() => ({ findUnique: vi.fn(), createMany: vi.fn() }));
vi.mock('@/server/db', () => ({ db: () => ({ operationalAudit: audit }) }));
vi.mock('@/server/log', () => ({ log: vi.fn() }));
vi.mock('@/server/runtime-diagnostics', () => ({
  reportRuntimeDiagnostics: vi.fn(),
}));

vi.mock('@/server/admin', () => ({ adminActor: vi.fn() }));
vi.mock('@/server/recognition-access', () => ({ recognitionOwner: vi.fn() }));
vi.mock('@/server/auth', () => ({
  requireOrigin: vi.fn(),
  rateLimit: vi.fn(),
}));
vi.mock('@/server/env', () => ({
  readEnv: () => ({
    ETH_RPC_URL: 'https://rpc.invalid/private-credential',
    RPC_TIMEOUT_MS: 1000,
    RPC_RETRIES: 0,
    RPC_CONCURRENCY: 3,
  }),
}));
vi.mock('@/integrations/blockchain', () => ({
  validateContract: vi.fn(),
  squigsAbi: [],
}));

const alice = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const bob = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const dead = '0x000000000000000000000000000000000000dEaD';
const hash = (n: bigint) => numberToHex(n, { size: 32 });
let timeOffset = 0n;

function block(number: bigint) {
  return {
    number,
    hash: hash(number),
    parentHash: hash(number - 1n),
    // Include a missed slot before block 96.
    timestamp: timeOffset + 1000n + number * 12n + (number >= 96n ? 12n : 0n),
  };
}

type Batch = {
  blockNumber: bigint;
  allowFailure: boolean;
  contracts: { address: Address; functionName: string; args: [bigint] }[];
};
const getBlock = vi.fn(
  async (args: { blockNumber?: bigint; blockTag?: string }) =>
    block(args.blockTag === 'finalized' ? 100n : args.blockNumber!),
);
const multicall = vi.fn(async ({ contracts }: Batch) =>
  contracts.map(({ args: [id] }) =>
    id === 1n
      ? dead
      : id === 2n
        ? zeroAddress
        : id === 3n
          ? alice
          : id === 4n
            ? '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
            : bob,
  ),
);
type CodeRequest = { id: number; method: string; params: [string, string] };
const getCode = vi.fn((address: string): string | null =>
  address === alice ? '0xef0100' : '0x',
);
const codeRequests: CodeRequest[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  timeOffset = 0n;
  vi.stubGlobal('uglydexRecognition2026', undefined);
  codeRequests.length = 0;
  vi.mocked(adminActor).mockResolvedValue('collector:owner');
  vi.mocked(recognitionOwner).mockResolvedValue(null);
  vi.mocked(validateContract).mockResolvedValue({
    getBlock,
    multicall,
  } as unknown as Awaited<ReturnType<typeof validateContract>>);
  // Exercise the real viem HTTP batching and response reordering.
  vi.stubGlobal('fetch', async (_url: string, options: RequestInit) => {
    const batch: CodeRequest[] = JSON.parse(String(options.body));
    codeRequests.push(...batch);
    return Response.json(
      batch
        .map(({ id, params }) => ({
          jsonrpc: '2.0',
          id,
          result: getCode(params[0]),
        }))
        .reverse(),
    );
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('recognition snapshot', () => {
  it('reads IDs 1–4444 once, sorts unique addresses, excludes burns and flags code without dropping holders', async () => {
    const result = await recognitionSnapshot({ cutoff: null });
    expect(result).toEqual({
      cutoff: null,
      blockNumber: 100,
      blockHash: hash(100n),
      timestamp: 2212,
      tokenCount: 4444,
      excluded: 2,
      recipients: [alice, bob],
      contracts: [alice],
    });
    const batches = multicall.mock.calls.map(([batch]) => batch);
    expect(batches).toHaveLength(45);
    expect(
      batches.every((b) => b.blockNumber === 100n && !b.allowFailure),
    ).toBe(true);
    const calls = batches.flatMap((b) => b.contracts);
    expect(
      calls.every(
        (c) => c.address === SQUIGS_CONTRACT && c.functionName === 'ownerOf',
      ),
    ).toBe(true);
    expect(calls.map((c) => c.args[0])).toEqual(
      Array.from({ length: 4444 }, (_, i) => BigInt(i + 1)),
    );
    expect(
      codeRequests.map(({ method, params }) => [method, ...params]),
    ).toEqual([
      ['eth_getCode', alice, '0x64'],
      ['eth_getCode', bob, '0x64'],
    ]);
  });

  it.each([
    [2164, 95], // exactly the timestamp of block 96
    [2152, 95], // in the skipped slot
    [2165, 96],
    [2212, 99], // finalized block is the successor
  ])('selects the last block strictly before %i', async (cutoff, number) => {
    const result = await recognitionSnapshot({ cutoff });
    expect(result.blockNumber).toBe(number);
    expect(result.timestamp).toBeLessThan(cutoff);
    expect(
      multicall.mock.calls.every(
        ([batch]) => batch.blockNumber === BigInt(number),
      ),
    ).toBe(true);
    expect(
      codeRequests.every(({ params }) => params[1] === numberToHex(number)),
    ).toBe(true);
  });

  it('resumes a preview at its original finalized block', async () => {
    const result = await recognitionSnapshot({ cutoff: null, blockNumber: 79 });
    expect(result.blockHash).toBe(hash(79n));
    expect(result.blockNumber).toBe(79);
    expect(result.cutoff).toBeNull();
  });

  it('fails closed if the successor does not extend the selected block', async () => {
    getBlock.mockResolvedValueOnce({ ...block(100n), parentHash: hash(98n) });
    await expect(recognitionSnapshot({ cutoff: 2212 })).rejects.toThrow(
      'BLOCK_CHANGED',
    );
    expect(multicall).not.toHaveBeenCalled();
  });
  it('rechecks the pinned block hash after reading ownership and code', async () => {
    getBlock
      .mockResolvedValueOnce(block(100n))
      .mockResolvedValueOnce({ ...block(100n), hash: hash(999n) });
    await expect(recognitionSnapshot({ cutoff: null })).rejects.toThrow(
      'BLOCK_CHANGED',
    );
  });
  it('rejects a partial owner batch', async () => {
    multicall.mockResolvedValueOnce([]);
    await expect(recognitionSnapshot({ cutoff: null })).rejects.toThrow(
      'INCOMPLETE_OWNERSHIP',
    );
    expect(multicall).toHaveBeenCalledTimes(3);
    expect(getCode).not.toHaveBeenCalled();
  });
  it('rejects missing code instead of treating it as an empty account', async () => {
    getCode.mockReturnValueOnce(null);
    await expect(recognitionSnapshot({ cutoff: null })).rejects.toThrow(
      'RPC_RETRIES_EXHAUSTED',
    );
  });
});

function post(body: unknown) {
  return POST(
    new Request('https://test.invalid/api/admin/recognition/snapshot', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
}

describe('admin recognition snapshot POST', () => {
  it('returns a private, replayable snapshot with no wallet identity metadata', async () => {
    const response = await post({ cutoff: null, blockNumber: 85 });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      cutoff: null,
      blockNumber: 85,
      blockHash: hash(85n),
      timestamp: 2020,
      tokenCount: 4444,
      excluded: 2,
      recipients: [alice, bob],
      contracts: [alice],
    });
  });
  it.each(['card-session', 'wallet-session'] as const)(
    'allows an authenticated owner through %s with the same origin checks and rate limit',
    async (access) => {
      vi.mocked(adminActor).mockResolvedValue(null);
      vi.mocked(recognitionOwner).mockResolvedValue(access);
      expect((await post({ cutoff: null })).status).toBe(200);
      expect(requireOrigin).toHaveBeenCalledTimes(1);
      expect(rateLimit).toHaveBeenCalledWith(
        'admin-recognition-snapshot',
        'recognition-owner',
        5,
      );
    },
  );
  it('requires a card owner or an authenticated admin and checks origin before using RPC', async () => {
    vi.mocked(adminActor).mockResolvedValueOnce(null);
    expect((await post({ cutoff: null })).status).toBe(404);
    vi.mocked(requireOrigin).mockImplementationOnce(() => {
      throw new Error('ORIGIN_REJECTED');
    });
    expect((await post({ cutoff: null })).status).toBe(403);
    vi.mocked(rateLimit).mockRejectedValueOnce(new Error('RATE_LIMITED'));
    expect((await post({ cutoff: null })).status).toBe(429);
    expect(validateContract).not.toHaveBeenCalled();
  });
  it('rejects ambiguous, missing and malformed requests', async () => {
    for (const body of [
      {},
      { cutoff: 1000, blockNumber: 1 },
      { cutoff: 1.5 },
      { cutoff: null, blockNumber: -1 },
      { cutoff: null, recipients: [alice] },
    ])
      expect((await post(body)).status).toBe(400);
    expect(validateContract).not.toHaveBeenCalled();
  });
  it('refuses cutoffs and pinned blocks beyond finality', async () => {
    expect((await post({ cutoff: 2213 })).status).toBe(409);
    expect((await post({ cutoff: null, blockNumber: 101 })).status).toBe(409);
    expect(multicall).not.toHaveBeenCalled();
  });
  it('returns no partial results or RPC details on owner lookup failures', async () => {
    multicall.mockRejectedValueOnce(
      new Error('https://rpc.invalid/private-credential'),
    );
    const response = await post({ cutoff: null });
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = await response.json();
    expect(Object.keys(data)).toEqual(['error']);
    expect(data.error).not.toContain('private-credential');
  });
});

type AuditRow = {
  id: string;
  actor: string;
  action: string;
  subject: string;
  detail: RecognitionSnapshot;
};
const firstRequest = { cutoff: FIRST_CUTOFF };
const start = Date.parse('2027-01-01T05:20:00Z');
const end = start + 48 * 60 * 60_000;
let row: AuditRow | undefined;

describe('first-edition preservation', () => {
  beforeEach(() => {
    timeOffset = BigInt(FIRST_CUTOFF) - 2212n;
    row = undefined;
    audit.findUnique.mockImplementation(async ({ where }) =>
      row && row.id === where.id ? structuredClone(row) : null,
    );
    audit.createMany.mockImplementation(async ({ data, skipDuplicates }) => {
      if (row && skipDuplicates) return { count: 0 };
      row = structuredClone(data[0]);
      return { count: 1 };
    });
  });

  it('persists through the guarded POST once and replays without historical RPC access', async () => {
    vi.mocked(adminActor).mockResolvedValueOnce(null);
    expect((await post(firstRequest)).status).toBe(404);
    expect(audit.findUnique).not.toHaveBeenCalled();
    const created = await post(firstRequest);
    const expected = await created.json();
    expect(created.status).toBe(200);
    expect(row?.detail).toEqual(expected);
    expect(row?.id).toBe('6cfb6d64-4301-4891-9caa-5514d418bb43');
    expect(row?.detail.timestamp).toBe(FIRST_CUTOFF - 12);
    expect(audit.createMany).toHaveBeenCalledExactlyOnceWith({
      data: [row],
      skipDuplicates: true,
    });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'recognition.snapshot_2026_saved',
      { blockNumber: 99, recipients: 2 },
    );
    const replay = await post(firstRequest);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(expected);
    expect(audit.createMany).toHaveBeenCalledTimes(1);
    expect(validateContract).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('converges on one insert during a race between replicas', async () => {
    const [a, b] = await Promise.all([
      recognitionSnapshot(firstRequest),
      recognitionSnapshot(firstRequest),
    ]);
    expect(a).toEqual(b);
    expect(a).toEqual(row?.detail);
    expect(log).toHaveBeenCalledTimes(1);
    expect(audit.createMany.mock.calls.every(([q]) => q.skipDuplicates)).toBe(
      true,
    );
  });

  it('never persists previews, other cutoffs, incomplete reads or unfinalized results', async () => {
    await recognitionSnapshot({ cutoff: null });
    await recognitionSnapshot({ cutoff: FIRST_CUTOFF - 1 });
    expect(audit.findUnique).not.toHaveBeenCalled();
    timeOffset -= 1n;
    expect((await post(firstRequest)).status).toBe(409);
    timeOffset += 1n;
    multicall.mockResolvedValueOnce([]);
    expect((await post(firstRequest)).status).toBe(503);
    expect(audit.createMany).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses corrupted or unrelated audit rows without overwriting or leaking their details', async () => {
    await recognitionSnapshot(firstRequest);
    const original = row!;
    for (const bad of [
      { ...original, action: 'OTHER_ACTION' },
      { ...original, subject: 'other-collection' },
      { ...original, detail: { ...original.detail, cutoff: null } },
      { ...original, detail: { ...original.detail, recipients: [bob, alice] } },
      { ...original, detail: { ...original.detail, contracts: [dead] } },
      {
        ...original,
        detail: { ...original.detail, unintendedField: 'private-credential' },
      },
    ]) {
      audit.findUnique.mockResolvedValueOnce(bad);
      const response = await post(firstRequest);
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain('private-credential');
    }
    expect(validateContract).toHaveBeenCalledTimes(1);
    expect(audit.createMany).toHaveBeenCalledTimes(1);
  });

  it('fails closed when persistence fails and returns no recipients', async () => {
    audit.createMany.mockRejectedValueOnce(new Error('private-credential'));
    const response = await post(firstRequest);
    expect(response.status).toBe(503);
    expect(Object.keys(await response.json())).toEqual(['error']);
    expect(log).not.toHaveBeenCalled();
  });

  it('makes no early reads, retries after five minutes, and stops after success', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(start - 60_000);
    audit.findUnique.mockRejectedValueOnce(new Error('database offline'));
    scheduleRecognitionSnapshot();
    scheduleRecognitionSnapshot();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(audit.findUnique).not.toHaveBeenCalled();
    expect(validateContract).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(audit.findUnique).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    expect(audit.findUnique).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(row?.detail.timestamp).toBe(FIRST_CUTOFF - 12);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(audit.findUnique).toHaveBeenCalledTimes(3);
    expect(audit.createMany).toHaveBeenCalledTimes(1);
  });

  it('stops retries at the window boundary, leaving on-demand creation available', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(end - 1_000);
    audit.findUnique.mockRejectedValueOnce(new Error('database offline'));
    scheduleRecognitionSnapshot();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(audit.findUnique).toHaveBeenCalledTimes(1);
    scheduleRecognitionSnapshot();
    expect(vi.getTimerCount()).toBe(0);
    const manual = post(firstRequest);
    await vi.advanceTimersByTimeAsync(100);
    expect((await manual).status).toBe(200);
    expect(audit.createMany).toHaveBeenCalledTimes(1);
  });

  it.each(['false', 'true'])(
    'only schedules in the production Node web runtime with diagnostics %s',
    async (diagnostics) => {
      startAgent.mockClear();
      vi.useFakeTimers();
      vi.setSystemTime(start - 60_000);
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('APP_ENV', 'production');
      vi.stubEnv('NEXT_RUNTIME', 'nodejs');
      vi.stubEnv('NEXT_PHASE', 'phase-production-server');
      vi.stubEnv('READ_ONLY_STARTUP_DIAGNOSTICS', diagnostics);
      for (const [key, value] of [
        ['NODE_ENV', 'development'],
        ['APP_ENV', 'staging'],
        ['NEXT_RUNTIME', 'edge'],
        ['NEXT_PHASE', 'phase-production-build'],
      ]) {
        const old = process.env[key];
        vi.stubEnv(key, value);
        await register();
        await vi.dynamicImportSettled();
        expect(vi.getTimerCount()).toBe(0);
        expect(startAgent).not.toHaveBeenCalled();
        vi.stubEnv(key, old);
      }
      await register();
      await vi.dynamicImportSettled();
      expect(vi.getTimerCount()).toBe(1);
      expect(startAgent).toHaveBeenCalledTimes(1);
      expect(audit.findUnique).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith('recognition.snapshot_2026_scheduled', {
        scheduledFor: '2027-01-01T05:20:00.000Z',
      });
    },
  );
});
