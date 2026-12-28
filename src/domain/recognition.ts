import {
  encodeAbiParameters,
  formatGwei,
  getAddress,
  isAddress,
  keccak256,
  maxUint256,
  parseGwei,
  zeroAddress,
  type Address,
} from 'viem';
import type { RecognitionSnapshot } from './recognition-snapshot';

export const FIRST_CUTOFF = 1798779600;
export const RECOGNITION_PATH = '/recognition';
export const RECOGNITION_STATEMENT =
  'Sign in to Squigs Recognition Cards only. This does not link accounts or authorize a transaction.';
export const DEFAULT_FEE_GWEI = '2';
export const TIP = 2_000_000n;
export type FeeCaps = Readonly<{ deployment: bigint; airdrop: bigint }>;
export type FeeInputs = Record<keyof FeeCaps, string>;

export function parseFeeCap(value: unknown) {
  // Reject precision loss, signs and exponents before parsing into integer wei.
  if (typeof value !== 'string' || value.length > 80) return null;
  const input = value.trim();
  if (!/^(?:\d+|\d*\.\d{1,9})$/.test(input)) return null;
  const cap = parseGwei(input.startsWith('.') ? '0' + input : input);
  return cap > TIP && cap <= maxUint256 ? cap : null;
}

export function parseFeeCaps(input: unknown): FeeCaps | null {
  if (!input || typeof input !== 'object') return null;
  const values = input as Partial<FeeInputs>;
  const deployment = parseFeeCap(values.deployment);
  const airdrop = parseFeeCap(values.airdrop);
  return deployment && airdrop ? { deployment, airdrop } : null;
}

export function feeInputs(caps: FeeCaps): FeeInputs {
  return {
    deployment: formatGwei(caps.deployment),
    airdrop: formatGwei(caps.airdrop),
  };
}

export const CHUNK = 100;

export function assertSigner(address: string) {
  if (
    !isAddress(address, { strict: false }) ||
    keccak256(address) !==
      '0xf0dc594a6651d7de0321a5bf6beedee9896b5e2fb6d8f16b71c459d85874df16'
  )
    throw new Error(
      'Select the approved owner wallet 0x1929…5808, then reconnect.',
    );
  return getAddress(address);
}

export function validateList(
  snapshot: RecognitionSnapshot,
  cutoff: number | null,
) {
  const {
    recipients,
    contracts,
    tokenCount,
    excluded,
    blockNumber,
    blockHash,
    timestamp,
  } = snapshot;
  if (
    snapshot.cutoff !== cutoff ||
    !Number.isSafeInteger(blockNumber) ||
    blockNumber < 1 ||
    !/^0x[a-f0-9]{64}$/i.test(blockHash) ||
    !Number.isSafeInteger(timestamp) ||
    timestamp <= 0 ||
    (cutoff !== null && timestamp >= cutoff) ||
    tokenCount !== 4444 ||
    !Number.isSafeInteger(excluded) ||
    excluded < 0 ||
    !recipients.length ||
    recipients.length > tokenCount - excluded ||
    recipients.some(
      (a, i) =>
        !/^0x[a-f0-9]{40}$/.test(a) ||
        a === zeroAddress ||
        a === '0x000000000000000000000000000000000000dead' ||
        (i && recipients[i - 1] >= a),
    ) ||
    contracts.some((a) => !recipients.includes(a)) ||
    new Set(contracts).size !== contracts.length
  )
    throw new Error(
      'Incomplete or inconsistent snapshot. Reload it before continuing.',
    );
}

export function batches(wallets: Address[]) {
  const result = [];
  for (let i = 0; i < wallets.length; i += CHUNK) {
    const list = wallets.slice(i, i + CHUNK);
    result.push({
      list,
      hash: keccak256(encodeAbiParameters([{ type: 'address[]' }], [list])),
      full: (1n << BigInt(list.length)) - 1n,
    });
  }
  return result;
}

export function countBits(mask: bigint) {
  if (mask < 0n) throw new Error('Invalid mask.');
  return mask.toString(2).replaceAll('0', '').length;
}

export function deliveryMask(
  list: Address[],
  delivered: bigint,
  held: ReadonlySet<Address>,
) {
  return (
    list.reduce((m, a, i) => (held.has(a) ? m : m | (1n << BigInt(i))), 0n) &
    ~delivered
  );
}

export class FeePause extends Error {}

export function feeQuote(baseFee: bigint, cap: bigint) {
  if (cap <= TIP || cap > maxUint256) throw new Error('Invalid gas cap.');
  const total = baseFee + TIP;
  return {
    base: formatGwei(baseFee),
    tip: formatGwei(TIP),
    total: formatGwei(total),
    withinCap: total <= cap,
  };
}

export function feeLimits(
  baseFee: bigint | null | undefined,
  estimate: bigint,
  cap: bigint,
) {
  if (baseFee == null || baseFee < 0n)
    throw new FeePause(
      'Paused. Could not read the Ethereum base fee. Check your wallet connection and select Check gas.',
    );
  const quote = feeQuote(baseFee, cap);
  if (!quote.withinCap)
    throw new FeePause(
      `Paused at ${quote.total} gwei including the tip. Your cap is ${formatGwei(cap)} gwei. Retry when the gas panel shows Within cap.`,
    );
  const gas = (estimate * 12n + 9n) / 10n;
  if (estimate <= 0n || gas > 8_000_000n)
    throw new Error(
      'Gas limit outside the expected range. Check receivers or send a smaller subset.',
    );
  return { gas, maxFeePerGas: cap, maxPriorityFeePerGas: TIP };
}
