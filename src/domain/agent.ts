import { z } from 'zod';
import {
  encodeFunctionData,
  concatHex,
  encodeAbiParameters,
  type Hex,
  parseAbi,
  parseEther,
  parseGwei,
  getAddress,
  isAddress,
  keccak256,
  stringToHex,
  formatEther,
  type Address,
} from 'viem';
export const dropAbi = parseAbi([
  'function creator() view returns (address)',
  'function opens() view returns (uint256)',
  'function closes() view returns (uint256)',
  'function minted() view returns (uint256)',
  'function mint(uint256 quantity,uint256 starts,uint256 expires,bytes32 order) payable',
]);
export const dropHash =
  '0x6379cfb51ba669ac97712a7fc731ebae869ab39466b0963c581079a8b3e0e269';
export const walletField = z
  .string()
  .refine((v) => isAddress(v))
  .transform((v) => getAddress(v));
export const ceilingField = z
  .string()
  .regex(/^0(\.\d{1,18})?$/)
  .refine((v) => parseEther(v) > 0n && parseEther(v) <= parseEther('0.02'));
export const patches = ['Radar', 'Bolt', 'Orbit'] as const;
export const profileFields = z.strictObject({
  patch: z.enum(patches).optional(),
  name: z.string().trim().min(1).max(28),
  token: z.number().int().min(1).max(4444).nullable(),
  ceiling: ceilingField,
  enabled: z.boolean(),
});
const hashField = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/)
  .transform((v) => v.toLowerCase() as Hex);
const baseFields = z.strictObject({
  method: z.enum(['field', 'public', 'allowlist', 'proof']).optional(),
  proof: z.array(hashField).max(32).optional(),
  contract: walletField,
  fallbackQuantity: z.union([z.literal(1), z.literal(2)]).optional(),
  supplyBuffer: z.number().int().min(0).max(10).optional(),
  priority: z.enum(['0.00025', '0.0005', '0.001']).optional(),
  quantity: z.number().int().min(1).max(3),
  price: z
    .string()
    .regex(/^0(\.\d{1,18})?$/)
    .refine((v) => parseEther(v) <= parseEther('0.02')),
  starts: z.number().int().min(1).max(4102444800),
  minutes: z.number().int().min(1).max(60),
  fee: z
    .string()
    .regex(/^(0|[1-9]\d?)(\.\d{1,9})?$/)
    .refine((v) => parseGwei(v) > 0n && parseGwei(v) <= parseGwei('10')),
  budget: ceilingField,
  maxBump: z
    .union([z.literal(0), z.literal(25), z.literal(50), z.literal(100)])
    .optional(),
  retries: z.number().int().min(0).max(5),
});
const valid = (p: z.infer<typeof baseFields>) =>
  (!p.fallbackQuantity || (p.fallbackQuantity < p.quantity && !p.maxBump)) &&
  (!(p.fallbackQuantity || p.supplyBuffer) ||
    (!!p.method && p.method !== 'field')) &&
  (!p.priority || (!p.maxBump && parseGwei(p.priority) <= parseGwei(p.fee))) &&
  (isProof(p.method)
    ? !!p.proof
    : !p.proof?.length && (p.method === 'public' || p.price === '0.0001'));
export const draftFields = baseFields.refine(valid);
export const planFields = baseFields
  .extend({
    gasCeiling: baseFields.shape.fee.optional(),
    codeHash: hashField.optional(),
    tip: z
      .string()
      .regex(/^0\.\d{1,9}$/)
      .refine((v) => parseGwei(v) > 0n && parseGwei(v) <= 1000000n)
      .optional(),
    nonce: z.number().int().min(0).max(2147483647),
    id: z.uuid(),
  })
  .refine(valid)
  .refine(
    (p) =>
      external(p) === !!p.codeHash &&
      (!p.priority || p.priority === p.tip) &&
      (!p.gasCeiling || parseGwei(p.fee) <= parseGwei(p.gasCeiling)) &&
      (!p.tip || parseGwei(p.tip) <= parseGwei(p.fee)),
  );
export type Draft = z.infer<typeof draftFields>;
export type Plan = z.infer<typeof planFields>;
export type Profile = z.infer<typeof profileFields>;
export function alternative(p: Plan): Plan | undefined {
  if (!p.fallbackQuantity) return;
  const { fallbackQuantity, ...original } = p;
  return planFields.parse({ ...original, quantity: fallbackQuantity });
}
export type ValidationTrace = {
  host: string;
  ms: number;
  state: 'pending' | 'unavailable' | 'rule' | 'complete';
  checks: Record<string, number>;
};
export type Timing = {
  validations?: ValidationTrace[];
  warmDbMs?: number;
  signedFallback?: number;
  usedFallback?: boolean;
  requested?: number;
  remaining?: number;
  race?: {
    position: number;
    inclusion?: number;
    ahead?: number;
    others?: number;
    earlierTokens?: number;
  };

  version?: string;
  prechecked?: boolean;
  slowest?: string;
  wake?: number;
  outlier?: boolean;
  probes: {
    score?: number;
    host: string;
    ms: number;
    block: number;
    ok: boolean;
  }[];
  preferred: string;
  checks: Record<string, number>;
  validation: number;
  claim: number;
  relayWait: number;
};
export type Activity = {
  timing?: Timing | null;
  deliveries?: {
    key: string;
    event: string;
    at: string;
    status: string;
    link?: string;
    deliveredAt?: string;
  }[];

  id: string;
  plan: Plan;
  txHash: string;
  status: string;
  note: string;
  attempts: number;
  strategy?: string | null;
  checkpoint?: string | null;
  watch?: string | null;
  gasWei?: string | null;
  priorHash?: string | null;
  releasedAt?: string | null;
  updatedAt?: string;
};
export type Overview = {
  profile: Profile;
  draft: Draft | null;
  activity: Activity[];
  trial?: {
    mean: number | null;
    fallbacks: number;
    tokens: number;
    retries: number;
    inclusion: number | null;
    measured: number;
    prevented: number;
    dependent: number;
    count: number;
    samples: number;
    confirmed: number;
    preflight: number;
    outliers: number;
    notified: number | null;
    median: number | null;
    p95: number | null;
  };
  benchmark?: {
    count: number;
    confirmed: number;
    samples: number;
    median: number | null;
    p95: number | null;
    under50: number;
    replacements: number;
  };
  record?: {
    samples: number;
    median: number | null;
    p95: number | null;
    confirmation: number | null;
    gasPercent: number | null;
    wins: number;
    failed: number;
    cancelled: number;
    minted: number;
    gas: string;
    missing: number;
    fastest: number | null;
    average: number | null;
    reasons: string[];
  };
  tokens: number[];
  alerts?: { available: boolean; enabled: boolean; last: string | null };
};
export const liveStates = ['armed', 'broadcasting', 'pending'];
export const expires = (p: Draft) => p.starts + 60 * p.minutes;
export function costs(p: Draft) {
  const gas = 1500000n;
  const maxFeePerGas = parseGwei(p.fee);
  const value = BigInt(p.quantity) * parseEther(p.price);
  return { gas, maxFeePerGas, value, total: value + gas * maxFeePerGas };
}
export function checkCost(p: Draft, cap: string) {
  const { total } = costs(p);
  if (total > parseEther(p.budget) || total > parseEther(cap))
    throw Error(
      'Worst-case cost is ' + formatEther(total) + ' ETH. Check both limits.',
    );
}
export function exactMint(p: Plan, address: Address) {
  const { gas, maxFeePerGas, value } = costs(p);
  const order = keccak256(
    stringToHex(
      JSON.stringify([p.id, address.toLowerCase(), p.retries, p.budget]),
    ),
  );
  const data = external(p)
    ? externalData(p)
    : encodeFunctionData({
        abi: dropAbi,
        functionName: 'mint',
        args: [BigInt(p.quantity), BigInt(p.starts), BigInt(expires(p)), order],
      });
  return {
    to: p.contract,
    value,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas: p.tip
      ? parseGwei(p.tip)
      : maxFeePerGas < 100000n
        ? maxFeePerGas
        : 100000n,
    nonce: p.nonce,
    chainId: 11155111,
    type: 'eip1559',
    data,
  } as const;
}

export const queueSize = 5;
export const methods = {
  field: 'Ugly Agent Field Test',
  public: 'mint(uint256)',
  allowlist: 'allowlistMint(uint256,bytes32[])',
  proof: 'mint(uint256,bytes32[])',
};
export function external(p: { method?: string }) {
  return !!p.method && p.method !== 'field';
}
export function isProof(method?: string) {
  return method === 'allowlist' || method === 'proof';
}
export function externalData(p: Draft) {
  const q = BigInt(p.quantity);
  if (p.method === 'public')
    return encodeFunctionData({
      abi: parseAbi(['function mint(uint256) payable']),
      args: [q],
    });
  if (!isProof(p.method) || !p.proof)
    throw Error('Choose a mint method and proof.');
  return encodeFunctionData({
    abi: parseAbi([
      'function allowlistMint(uint256,bytes32[]) payable',
      'function mint(uint256,bytes32[]) payable',
    ]),
    functionName: p.method === 'proof' ? 'mint' : 'allowlistMint',
    args: [q, p.proof],
  });
}
export function validProof(address: Address, proof: Hex[], root: Hex) {
  const encoded = encodeAbiParameters([{ type: 'address' }], [address]);
  return [
    keccak256(address),
    keccak256(encoded),
    keccak256(keccak256(encoded)),
  ].some(
    (leaf) =>
      proof.reduce(
        (h, v) => keccak256(concatHex(h < v ? [h, v] : [v, h])),
        leaf,
      ) === root.toLowerCase(),
  );
}
export function nextOrder(
  queue: Plan[],
  draft: Draft,
  nonce: number,
  balance: bigint,
) {
  if (queue.length >= queueSize)
    throw Error('Queue full. Wait for an order to settle.');
  let total = costs(draft).total;
  for (const job of queue) {
    if (job.nonce !== nonce++)
      throw Error(
        'Queue nonce changed. Wait for settlement or cancel and re-sign.',
      );
    if (draft.starts < expires(job))
      throw Error('Add orders in time order, after the last window closes.');
    total += costs(job).total;
  }
  if (total > balance || total > parseEther('0.02'))
    throw Error('Queue exceeds wallet balance or the 0.02 ETH queue limit.');
  return nonce;
}

export function asDraft(p: Plan, ceiling = p.fee): Draft {
  return draftFields.parse(
    Object.fromEntries(
      Object.entries({ ...p, fee: ceiling }).filter(
        ([k]) => !['id', 'nonce', 'codeHash', 'tip', 'gasCeiling'].includes(k),
      ),
    ),
  );
}
