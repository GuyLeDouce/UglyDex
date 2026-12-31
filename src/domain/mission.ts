import {
  getAddress,
  isAddress,
  formatGwei,
  parseGwei,
  type Hex,
  type Address,
} from 'viem';
import type { Draft } from './agent';
export type Method = NonNullable<Draft['method']>;
export type Scan = {
  contract: Address;
  name: string;
  methods: Method[];
  source: string;
  platform?: string;
  guaranteed?: boolean;
  eligible?: boolean;
  mintedByWallet?: number;
  wlPrice?: string;
  wlStart?: number;
  wlEnd?: number;
  warnings: string[];
  proof?: Hex[];
  root?: Hex;
  price?: string;
  opens?: number;
  closes?: number;
  limit?: number;
  remaining?: number;
  creator?: boolean;
  outlook?: ReturnType<typeof import('./beast').outlook>;
  fee: string;
  codeHash: Hex;
};
export function parseDrop(input: string) {
  let v = input.trim();
  if (!isAddress(v)) {
    const u = new URL(v);
    if (u.origin !== 'https://sepolia.etherscan.io' || u.username || u.password)
      throw Error('Use a Sepolia Etherscan contract link.');
    v =
      u.pathname.match(/^\/(?:address|token)\/(0x[0-9a-fA-F]{40})\/?$/)?.[1] ??
      '';
  }
  return getAddress(v);
}
export function gasQuote(
  base: bigint,
  suggested: bigint,
  cap: string,
  mode: Mode = 'Watcher',
) {
  const ceiling = parseGwei(cap);
  const normal =
    suggested > 1000000n ? 1000000n : suggested > 0n ? suggested : 100000n;
  const cheap = mode === 'Cheap & Ugly',
    rush = mode === 'Ugly Rush',
    full = mode === 'Full Send';
  const tip = full
    ? ceiling > base && ceiling - base < 1000000n
      ? ceiling - base
      : 1000000n
    : cheap
      ? (normal + 1n) / 2n
      : rush
        ? normal > 500000n
          ? 1000000n
          : normal * 2n
        : normal;
  const target = full || rush ? ceiling : base * (cheap ? 1n : 2n) + tip;
  if (base + tip > ceiling)
    throw Error('Current gas exceeds your cap. Wait or adjust the cap.');
  return {
    fee: rush ? cap : formatGwei(target < ceiling ? target : ceiling),
    tip: formatGwei(tip),
  };
}

export const modes = [
  'Cheap & Ugly',
  'Watcher',
  'Ugly Rush',
  'Full Send',
] as const;
export type Mode = (typeof modes)[number];
export function checkpoint(start: number, now = Date.now()) {
  const next = [86400, 3600, 600, 60, 15]
    .map((s) => start - s * 1000)
    .find((t) => t > now);
  return next ? new Date(next) : null;
}
export function bump(plan: import('./agent').Plan, percent = 25) {
  const cap = parseGwei(plan.fee),
    tip = plan.tip ? parseGwei(plan.tip) : cap < 100000n ? cap : 100000n;
  const raise = (v: bigint) => (v * BigInt(100 + percent) + 99n) / 100n;
  if (raise(cap) > parseGwei('10') || raise(tip) > 1000000n)
    throw Error('Replacement would exceed the protocol limits.');
  return { ...plan, fee: formatGwei(raise(cap)), tip: formatGwei(raise(tip)) };
}
export function risk(scan: Scan) {
  if (scan.remaining === 0 || scan.limit === 0) return 'Blocked';
  if (
    scan.warnings.some((w) =>
      /Additional execution|Sensitive selector|Payment not reported/.test(w),
    ) ||
    scan.price === undefined
  )
    return 'High risk';
  return scan.source.startsWith('Ugly Labs') && !scan.warnings.length
    ? 'Low risk'
    : 'Caution';
}

// Hold the actual approved fee and tip fixed across all stress scenarios.
export function stressFees(base: bigint, tip: bigint, ceiling: bigint) {
  return [10, 100, 1000].map((factor) => ({
    factor,
    fits: base * BigInt(factor) + tip <= ceiling,
  }));
}
