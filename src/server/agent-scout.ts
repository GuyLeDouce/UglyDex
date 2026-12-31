import 'server-only';
import { alternative } from '@/domain/agent';
import { feeMarket } from './agent-market';
import { competitiveTip } from '@/domain/competition';
import {
  decodeAbiParameters,
  encodeAbiParameters,
  concatHex,
  formatEther,
  parseEther,
  formatGwei,
  keccak256,
  numberToHex,
  parseAbi,
  toFunctionSelector,
  type Address,
  type Hex,
} from 'viem';
import {
  costs,
  dropHash,
  exactMint,
  external,
  isProof,
  methods,
  validProof,
  type Draft,
  type Plan,
} from '@/domain/agent';
import { gasQuote, type Mode, type Method, type Scan } from '@/domain/mission';
import { delegates, RuleError, type NodeClient } from './agent-chain';

export const benchmarkHash =
  '0x184d8bb7c8991625664b15e8bd5288a79de5174b5333f06b413bcf8ead473299';
const queueHash =
  '0x0c03f47c3ed402369cc66191adc7b5178b50841e67829dd16719498b4875c653';
const abi = parseAbi([
  'function name() view returns (string)',
  'function supportsInterface(bytes4) view returns (bool)',
  'function merkleRoot() view returns (bytes32)',
  'function creator() view returns (address)',
]);
// Only fixed method names from this module are passed here. Avoid repeated
// selector hashing in the release path without caching any chain state.
const selectors = new Map<string, Hex>();
function selector(signature: string) {
  const known = selectors.get(signature);
  if (known) return known;
  const value = toFunctionSelector(signature);
  selectors.set(signature, value);
  return value;
}
export async function scout(
  c: NodeClient,
  wallet: Address,
  contract: Address,
  // Dispatch only. inspectDrop independently checks live chain and bytecode.
  hint?: {
    prechecked?: boolean;
    code: Hex;
    head: Promise<{ baseFeePerGas?: bigint | null }>;
  },
): Promise<Scan> {
  const snapshot = hint
    ? undefined
    : await Promise.all([
        c.getChainId(),
        c.getCode({ address: contract }),
        c.getBlock(),
      ]);
  const code = hint?.code ?? snapshot?.[1];
  if ((snapshot && snapshot[0] !== 11155111) || !code || code === '0x')
    throw new RuleError('No contract found on Sepolia.');
  const codeHash = keccak256(code);
  const field = codeHash === dropHash,
    benchmark = codeHash === benchmarkHash,
    queue = benchmark || codeHash === queueHash;
  if (!field && delegates(code))
    throw new RuleError(
      'Proxy or delegated execution detected. This contract is unsupported.',
    );
  const has = (sig: string) => code.includes(selector(sig).slice(2));
  const choices: Method[] = field
    ? ['field']
    : (['public', 'allowlist', 'proof'] as const).filter((k) =>
        has(methods[k]),
      );
  if (!choices.length)
    throw new RuleError(
      'No supported mint method detected. Custom calldata is blocked.',
    );
  const target = { address: contract, abi };
  async function first(names: string[]) {
    for (const key of names) {
      const sig = key + '()';
      if (!has(sig)) continue;
      try {
        const { data } = await c.call({
          to: contract,
          account: wallet,
          data: selector(sig),
          gas: 180000n,
        });
        if (data?.length === 66) return BigInt(data);
      } catch {}
    }
  }
  async function walletRead(keys: string[]) {
    for (const key of keys) {
      const sig = key + '(address)';
      if (!has(sig)) continue;
      try {
        const { data } = await c.call({
          to: contract,
          account: wallet,
          gas: 180000n,
          data: concatHex([
            selector(sig),
            encodeAbiParameters([{ type: 'address' }], [wallet]),
          ]),
        });
        if (data?.length === 66) return BigInt(data);
      } catch {}
    }
  }
  const [
    nft,
    name,
    root,
    creator,
    price,
    start,
    end,
    max,
    used,
    limit,
    guaranteed,
    eligible,
    walletUsed,
    wlPrice,
    wlStart,
    wlEnd,
  ] = await Promise.all([
    benchmark && hint?.prechecked
      ? true
      : c
          .readContract({
            ...target,
            functionName: 'supportsInterface',
            args: ['0x80ac58cd'],
          })
          .catch(() => false),
    hint
      ? null
      : c.readContract({ ...target, functionName: 'name' }).catch(() => null),
    choices.some(isProof)
      ? c
          .readContract({ ...target, functionName: 'merkleRoot' })
          .catch(() => undefined)
      : undefined,
    field || queue
      ? c.readContract({ ...target, functionName: 'creator' })
      : undefined,
    first(['PRICE', 'mintPrice', 'price', 'cost']),
    first(['opens', 'saleStart', 'mintStart', 'startTime']),
    first(['closes', 'saleEnd', 'mintEnd', 'endTime']),
    first(['SUPPLY', 'MAX_SUPPLY', 'maxSupply']),
    first(['minted', 'totalMinted', 'totalSupply']),
    first(['maxPerWallet', 'maxMintPerWallet', 'walletLimit']),
    walletRead(['isGuaranteed', 'hasGuaranteedMint']),
    walletRead(['isAllowlisted', 'isWhitelisted']),
    walletRead(['mintedBy', 'numberMinted', 'walletMints']),
    first(['allowlistPrice', 'whitelistPrice', 'presalePrice']),
    first(['allowlistStart', 'presaleStart']),
    first(['allowlistEnd', 'presaleEnd']),
  ]);
  const block = hint ? await hint.head : snapshot![2];
  if (!nft) throw new RuleError('ERC-721 support could not be verified.');
  const supported = choices.filter((k) => !isProof(k) || root);
  if (!supported.length)
    throw new RuleError(
      'A readable merkleRoot() is required for allowlist mints.',
    );
  const warnings: string[] = [];
  if (!field && !queue)
    warnings.push(
      'Unknown bytecode. Source and payout destination are unverified. The mint payment goes directly to this contract. Verify it with the project.',
    );
  if (
    !field &&
    !queue &&
    ['setApprovalForAll(address,bool)', 'approve(address,uint256)'].some(has)
  )
    warnings.push(
      'Token approval functions detected. Common on ERC-721s. Ugly Agent cannot request them.',
    );
  if (
    !field &&
    !queue &&
    [
      'setApprovalForAll(address,address,bool)',
      'execute(address,uint256,bytes)',
      'multicall(bytes[])',
    ].some(has)
  )
    warnings.push(
      'Additional execution or permission methods detected. Review the contract before signing.',
    );
  if (!field && !queue) {
    if (
      [
        'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)',
        'transferOwnership(address)',
        'setPrice(uint256)',
        'setBaseURI(string)',
        'sweep(address)',
        'withdraw()',
      ].some(has)
    )
      warnings.push(
        'Sensitive selector detected. Check permits, owner controls and withdrawal rights in verified source. Selector matching is heuristic.',
      );
    if (price === undefined)
      warnings.push(
        'Payment not reported. Verify the exact ETH amount before signing. Paid mints need a readable price.',
      );
    if (choices.some(isProof) && wlPrice === undefined)
      warnings.push(
        'Allowlist price unavailable. The public price may differ. Paid allowlist orders are disabled.',
      );
  }
  if (creator && creator.toLowerCase() !== wallet.toLowerCase())
    throw new RuleError('Only the original test wallet can mint this drop.');
  const stamp = (n?: bigint) => (n && n < 4102444800n ? Number(n) : undefined);
  const safe = (n?: bigint) =>
    n !== undefined && n <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(n)
      : undefined;
  const supply = benchmark ? 64n : queue ? 24n : max;
  if (queue && (used === undefined || used > BigInt(benchmark ? 64 : 24)))
    throw Error('Unable to confirm test supply');
  const scan: Scan = {
    contract,
    codeHash,
    source:
      field || queue ? 'Ugly Labs · matching build' : 'External · unverified',
    name:
      name
        ?.replace(/[^a-zA-Z0-9 ._-]/g, '')
        .trim()
        .slice(0, 52) || 'Unnamed drop',
    methods: supported,
    platform: field
      ? 'Ugly Labs Field Test'
      : queue
        ? benchmark
          ? 'Ugly Labs Benchmark'
          : 'Ugly Labs Queue Test'
        : has('getAllowedSeaDrop()')
          ? 'SeaDrop selector · direct methods only'
          : has('explicitOwnershipOf(uint256)')
            ? 'ERC721A-like · unverified'
            : 'Direct ERC-721',
    guaranteed:
      guaranteed === 1n ? true : guaranteed === 0n ? false : undefined,
    eligible: eligible === 1n ? true : eligible === 0n ? false : undefined,
    mintedByWallet: safe(walletUsed),
    wlPrice: wlPrice === undefined ? undefined : formatEther(wlPrice),
    wlStart: stamp(wlStart),
    wlEnd: stamp(wlEnd),
    warnings,
    root,
    price: queue ? '0' : price !== undefined ? formatEther(price) : undefined,
    opens: stamp(start),
    closes: stamp(end),
    remaining: safe(
      supply !== undefined && used !== undefined && used <= supply
        ? supply - used
        : undefined,
    ),
    limit: safe(limit),
    creator: creator ? true : undefined,
    fee: formatGwei(block.baseFeePerGas ?? 0n),
  };
  if (root && !hint) {
    const candidates: Hex[][] = queue ? [[numberToHex(1, { size: 32 })]] : [[]];
    for (const method of ['getProof', 'proofOf', 'getMerkleProof']) {
      if (!has(method + '(address)')) continue;
      try {
        const data = concatHex([
          selector(method + '(address)'),
          encodeAbiParameters([{ type: 'address' }], [wallet]),
        ]);
        const result = await c.call({
          to: contract,
          data,
          account: wallet,
          gas: 300000n,
        });
        if (result.data && result.data.length <= 2178)
          candidates.push([
            ...decodeAbiParameters([{ type: 'bytes32[]' }], result.data)[0],
          ]);
      } catch {}
    }
    scan.proof = candidates.find((p) => validProof(wallet, p, root));
    if (!scan.proof)
      warnings.push(
        'No matching on-chain proof found. Paste the wallet proof from the project for verification.',
      );
  }
  return scan;
}
export async function rehearse(
  c: NodeClient,
  address: Address,
  draft: Draft,
  nonce: number,
  codeHash: Hex,
  adaptive: boolean,
  mode: Mode = 'Watcher',
  armed?: Plan,
) {
  const [block, tip, market] = await Promise.all([
    c.getBlock(),
    adaptive ? c.estimateMaxPriorityFeePerGas().catch(() => 100000n) : 100000n,
    adaptive ? feeMarket() : null,
  ]);
  const base = block.baseFeePerGas ?? 0n;
  let quote;
  try {
    quote = draft.priority
      ? { fee: draft.fee, tip: draft.priority }
      : adaptive
        ? gasQuote(base, competitiveTip(tip, market), draft.fee, mode)
        : { fee: draft.fee, tip: undefined };
  } catch {
    throw new RuleError(
      'Gas cap too low. Current base fee is ' +
        formatGwei(base) +
        ' gwei before the tip. Review the ceiling and simulate again.',
    );
  }
  const plan: Plan = armed ?? {
    ...draft,
    ...quote,
    gasCeiling: draft.fee,
    id: crypto.randomUUID(),
    nonce,
    ...(external(draft) ? { codeHash } : {}),
  };
  const tx = exactMint(plan, address);
  if (base + tx.maxPriorityFeePerGas > tx.maxFeePerGas)
    throw new RuleError(
      'Gas cap too low. Base plus tip requires ' +
        formatGwei(base + tx.maxPriorityFeePerGas) +
        ' gwei. Review and simulate again.',
    );
  // Only the pinned test drop can be rehearsed at a shifted start.
  const shifted = !external(plan) && BigInt(draft.starts) > block.timestamp;
  const data = shifted
    ? exactMint({ ...plan, starts: Number(block.timestamp) }, address).data
    : tx.data;
  try {
    const gas = await c.estimateGas({
      account: address,
      to: tx.to,
      data,
      value: tx.value,
      gas: tx.gas,
      maxFeePerGas: tx.maxFeePerGas,
      maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    });
    if (gas > tx.gas) throw Error();
    return {
      plan,
      market,
      gas: gas.toString(),
      shifted,
      block: block.number.toString(),
      max: formatEther(costs(plan).total),
    };
  } catch {
    if (external(plan) && BigInt(plan.starts) > block.timestamp) {
      try {
        await c.call({
          account: address,
          to: tx.to,
          data: tx.data,
          gas: tx.gas,
          value: tx.value,
          maxFeePerGas: tx.maxFeePerGas,
          maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
          blockOverrides: { time: BigInt(plan.starts) },
        });
        return {
          plan,
          market,
          gas: tx.gas.toString(),
          projected: true,
          block: block.number.toString(),
        };
      } catch {}
    }
    throw new RuleError(
      'Simulation failed. Check sale opening, price, proof, wallet limits and supply. Nothing was signed.',
    );
  }
}

export function validateTerms(s: Scan, p: Draft) {
  const wl = isProof(p.method);
  const price = wl ? (s.wlPrice ?? s.price) : s.price;
  const start = wl ? (s.wlStart ?? s.opens) : s.opens;
  const end = wl ? (s.wlEnd ?? s.closes) : s.closes;
  if (parseEther(p.price) > 0n && (wl ? s.wlPrice : s.price) === undefined)
    throw new RuleError(
      'Payment cannot be verified. A paid mint requires a readable price for its sale phase.',
    );
  if (price !== undefined && parseEther(price) !== parseEther(p.price))
    throw new RuleError(
      'Mint price changed or mismatched. Scan and sign again.',
    );
  if ((p.fallbackQuantity || p.supplyBuffer) && s.remaining === undefined)
    throw new RuleError('Supply unavailable. Protected skip.');
  if (
    p.supplyBuffer &&
    s.remaining !== undefined &&
    s.remaining < p.quantity + p.supplyBuffer
  )
    throw new RuleError('Supply buffer reached. Protected skip.');
  if (s.remaining !== undefined && s.remaining < p.quantity)
    throw new RuleError('Sold out or insufficient remaining supply.');
  if (s.limit !== undefined && (s.mintedByWallet ?? 0) + p.quantity > s.limit)
    throw new RuleError('Wallet limit exceeded.');
  if (wl && s.eligible === false)
    throw new RuleError('Allowlist eligibility changed.');
  if ((start && p.starts < start) || (end && p.starts + p.minutes * 60 > end))
    throw new RuleError('Sale window mismatch. Review and sign again.');
}

// Never downsize on a failed proof, changed price, or an RPC failure.
export function chooseOrder(s: Scan, p: Plan) {
  const smaller = alternative(p);
  const fits = (n: number) =>
    s.remaining !== undefined &&
    s.remaining >= n + (p.supplyBuffer ?? 0) &&
    (s.limit === undefined || (s.mintedByWallet ?? 0) + n <= s.limit);
  const chosen =
    smaller && !fits(p.quantity) && fits(smaller.quantity) ? smaller : p;
  validateTerms(s, chosen);
  return chosen;
}
