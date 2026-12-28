import 'server-only';
import { createPublicClient, http, numberToHex, type Hash } from 'viem';
import { mainnet } from 'viem/chains';
import { z } from 'zod';
import { mapLimited, retryRpc } from '@/domain/provenance';
import { FIRST_CUTOFF, validateList } from '@/domain/recognition';
import {
  recognitionRecipients,
  squigsCount,
  type RecognitionSnapshot,
} from '@/domain/recognition-snapshot';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { squigsAbi, validateContract } from '@/integrations/blockchain';
import { db } from '@/server/db';
import { readEnv } from '@/server/env';
import { log } from '@/server/log';

const snapshotRequest = z.union([
  z.strictObject({ cutoff: z.number().int().positive().max(9_999_999_999) }),
  z.strictObject({
    cutoff: z.null(),
    blockNumber: z.number().int().positive().optional(),
  }),
]);

type Block = {
  number: bigint;
  timestamp: bigint;
  hash: Hash;
  parentHash: Hash;
};

// Require the first block at or after the cutoff to have finalized too.
// Slots can be missed, so eligibility uses actual timestamps, never a slot estimate.
async function selectBlock(
  input: z.infer<typeof snapshotRequest>,
  finalized: Block,
  read: (number: bigint) => Promise<Block>,
) {
  if (input.cutoff === null) {
    if (input.blockNumber === undefined) return finalized;
    const number = BigInt(input.blockNumber);
    if (number > finalized.number) throw new Error('NOT_FINALIZED');
    return number === finalized.number ? finalized : read(number);
  }
  const cutoff = BigInt(input.cutoff);
  if (finalized.timestamp < cutoff) throw new Error('NOT_FINALIZED');

  // Start near the cutoff to avoid querying ancient blocks for recent snapshots.
  let after = finalized;
  let step = (after.timestamp - cutoff) / 12n + 1n;
  let before: Block;
  for (;;) {
    if (after.number === 0n) throw new Error('NO_ELIGIBLE_BLOCK');
    before = await read(after.number > step ? after.number - step : 0n);
    if (before.timestamp < cutoff) break;
    after = before;
    step *= 2n;
  }
  while (before.number + 1n < after.number) {
    const mid = await read((before.number + after.number) / 2n);
    if (mid.timestamp < cutoff) before = mid;
    else after = mid;
  }
  if (after.parentHash !== before.hash) throw new Error('BLOCK_CHANGED');
  return before;
}

async function scanBatches<T, R>(
  items: T[],
  size: number,
  concurrency: number,
  scan: (batch: T[]) => Promise<R[]>,
) {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    batches.push(items.slice(i, i + size));
  // Don't keep scheduling RPC work on sibling workers after a failed batch.
  let failed = false;
  const result = await mapLimited(batches, concurrency, async (batch) => {
    if (failed) throw new Error('INCOMPLETE_SNAPSHOT');
    try {
      return await scan(batch);
    } catch (error) {
      failed = true;
      throw error;
    }
  });
  return result.flat();
}

async function scanSnapshot(
  input: z.infer<typeof snapshotRequest>,
): Promise<RecognitionSnapshot> {
  const env = readEnv();
  if (!env.ETH_RPC_URL) throw new Error('RPC_UNCONFIGURED');
  const retry = <T>(run: () => Promise<T>) => retryRpc(run, env.RPC_RETRIES);
  const client = await retry(validateContract);
  async function readBlock(number?: bigint): Promise<Block> {
    const block = await retry(() =>
      number === undefined
        ? client.getBlock({ blockTag: 'finalized' })
        : client.getBlock({ blockNumber: number }),
    );
    if (
      typeof block.number !== 'bigint' ||
      typeof block.timestamp !== 'bigint' ||
      !Number.isSafeInteger(Number(block.number)) ||
      !Number.isSafeInteger(Number(block.timestamp)) ||
      block.number < 0n ||
      block.timestamp < 0n ||
      !/^0x[0-9a-fA-F]{64}$/.test(block.hash) ||
      (number !== undefined && number !== block.number)
    )
      throw new Error('UNVERIFIED_BLOCK');
    return block;
  }
  const block = await selectBlock(input, await readBlock(), readBlock);
  const ids = Array.from({ length: squigsCount }, (_, i) => i + 1);
  const owners = await scanBatches(
    ids,
    100,
    env.RPC_CONCURRENCY,
    async (tokens) => {
      const batch = await retry(() =>
        client.multicall({
          blockNumber: block.number,
          allowFailure: false,
          // One bounded Multicall3 request per group of 100 ownerOf calls.
          batchSize: 0,
          contracts: tokens.map((id) => ({
            address: SQUIGS_CONTRACT,
            abi: squigsAbi,
            functionName: 'ownerOf' as const,
            args: [BigInt(id)] as const,
          })),
        }),
      );
      if (batch.length !== tokens.length)
        throw new Error('INCOMPLETE_OWNERSHIP');
      return batch;
    },
  );
  const { recipients, excluded } = recognitionRecipients(owners);

  // Multicall3 has no code-size getter. Batch eth_getCode at the same height.
  // An unavailable response must not be mistaken for a wallet without code.
  const codeBatchSize = 20;
  const codeReader = createPublicClient({
    chain: mainnet,
    transport: http(env.ETH_RPC_URL, {
      timeout: env.RPC_TIMEOUT_MS,
      retryCount: 0,
      batch: { batchSize: codeBatchSize },
    }),
  });
  const height = numberToHex(block.number);
  const contracts = await scanBatches(
    recipients,
    codeBatchSize,
    env.RPC_CONCURRENCY,
    (wallets) =>
      retry(async () => {
        const codes = await Promise.all(
          wallets.map((wallet) =>
            codeReader.request({
              method: 'eth_getCode',
              params: [wallet, height],
            }),
          ),
        );
        if (
          codes.some(
            (code) =>
              typeof code !== 'string' || !/^0x(?:[a-fA-F0-9]{2})*$/.test(code),
          )
        )
          throw new Error('INCOMPLETE_CODE');
        return wallets.filter((_, i) => codes[i] !== '0x');
      }),
  );
  if ((await readBlock(block.number)).hash !== block.hash)
    throw new Error('BLOCK_CHANGED');
  return {
    cutoff: input.cutoff,
    blockNumber: Number(block.number),
    blockHash: block.hash,
    timestamp: Number(block.timestamp),
    tokenCount: ids.length,
    excluded,
    recipients,
    contracts,
  };
}

// A single insert-only key across all replicas and both entry points.
const firstEdition = {
  id: '6cfb6d64-4301-4891-9caa-5514d418bb43',
  actor: 'system:recognition',
  action: 'RECOGNITION_SNAPSHOT',
  subject: `ethereum:${SQUIGS_CONTRACT}:${FIRST_CUTOFF}`,
};
const hex = z.templateLiteral(['0x', z.string()]);
const storedSnapshot = z.strictObject({
  cutoff: z.literal(FIRST_CUTOFF),
  blockNumber: z.number(),
  blockHash: hex,
  timestamp: z.number(),
  tokenCount: z.number(),
  excluded: z.number(),
  recipients: z.array(hex).max(squigsCount),
  contracts: z.array(hex).max(squigsCount),
});

async function readFirstEdition() {
  const row = await db().operationalAudit.findUnique({
    where: { id: firstEdition.id },
  });
  if (!row) return null;
  const parsed = storedSnapshot.safeParse(row.detail);
  if (
    row.actor !== firstEdition.actor ||
    row.action !== firstEdition.action ||
    row.subject !== firstEdition.subject ||
    !parsed.success
  )
    throw new Error('INVALID_SAVED_SNAPSHOT');
  validateList(parsed.data, FIRST_CUTOFF);
  return parsed.data;
}

const runtime = globalThis as typeof globalThis & {
  uglydexRecognition2026?: NodeJS.Timeout | 'saved';
};

async function preserveFirstEdition() {
  let saved = await readFirstEdition();
  if (!saved) {
    const detail = await scanSnapshot({ cutoff: FIRST_CUTOFF });
    validateList(detail, FIRST_CUTOFF);
    // Do not hold a transaction open during RPC work. If another replica
    // committed first, return the same validated record it persisted.
    const { count } = await db().operationalAudit.createMany({
      data: [{ ...firstEdition, detail }],
      skipDuplicates: true,
    });
    saved = await readFirstEdition();
    if (!saved) throw new Error('SNAPSHOT_NOT_SAVED');
    if (count === 1)
      log('recognition.snapshot_2026_saved', {
        blockNumber: saved.blockNumber,
        recipients: saved.recipients.length,
      });
  }
  if (runtime.uglydexRecognition2026 !== 'saved') {
    clearTimeout(runtime.uglydexRecognition2026);
    runtime.uglydexRecognition2026 = 'saved';
  }
  return saved;
}

export async function recognitionSnapshot(
  body: unknown,
): Promise<RecognitionSnapshot> {
  const input = snapshotRequest.parse(body);
  return input.cutoff === FIRST_CUTOFF
    ? preserveFirstEdition()
    : scanSnapshot(input);
}

// The database remains authoritative across restarts. A process only needs a
// single unref'd timeout, with no RPC or database polling before the window.
export function scheduleRecognitionSnapshot() {
  if (runtime.uglydexRecognition2026) return;
  const firstAttempt = FIRST_CUTOFF * 1000 + 20 * 60_000;
  const stop = firstAttempt + 48 * 60 * 60_000;
  function schedule(at: number) {
    if (at >= stop || runtime.uglydexRecognition2026 === 'saved') return;
    // Node caps setTimeout at a little under 25 days.
    const delay = Math.min(2_147_483_647, Math.max(0, at - Date.now()));
    runtime.uglydexRecognition2026 = setTimeout(async () => {
      const now = Date.now();
      if (now >= stop || runtime.uglydexRecognition2026 === 'saved') return;
      if (now < at) return schedule(at);
      try {
        await preserveFirstEdition();
      } catch {
        schedule(Date.now() + 5 * 60_000);
      }
    }, delay).unref();
  }
  const scheduledFor = Math.max(firstAttempt, Date.now());
  if (scheduledFor < stop) {
    schedule(scheduledFor);
    log('recognition.snapshot_2026_scheduled', {
      scheduledFor: new Date(scheduledFor).toISOString(),
    });
  }
}
