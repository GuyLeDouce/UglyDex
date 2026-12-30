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
  warnings: string[];
  proof?: Hex[];
  root?: Hex;
  price?: string;
  opens?: number;
  closes?: number;
  limit?: number;
  remaining?: number;
  creator?: boolean;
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
export function gasQuote(base: bigint, suggested: bigint, cap: string) {
  const ceiling = parseGwei(cap);
  const tip =
    suggested > 1000000n ? 1000000n : suggested > 0n ? suggested : 100000n;
  const target = base * 2n + tip;
  if (base + tip > ceiling)
    throw Error('Current gas exceeds your cap. Wait or adjust the cap.');
  return {
    fee: formatGwei(target < ceiling ? target : ceiling),
    tip: formatGwei(tip),
  };
}
