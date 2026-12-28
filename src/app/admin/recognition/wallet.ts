import {
  createPublicClient,
  custom,
  encodeFunctionData,
  getAddress,
  keccak256,
  numberToHex,
  parseAbi,
  type Address,
  type Hex,
  type EIP1193Provider,
  type Hash,
} from 'viem';
import { mainnet } from 'viem/chains';
import artifact from '../../../../contracts/recognition/SquigsRecognition.json';
import {
  assertSigner,
  batches,
  countBits,
  DEFAULT_FEE_GWEI,
  feeInputs,
  feeLimits,
  FIRST_CUTOFF,
  parseFeeCaps,
  validateList,
  type FeeCaps,
} from '@/domain/recognition';
import type { RecognitionSnapshot } from '@/domain/recognition-snapshot';

const abi = parseAbi([
  'function owner() view returns (address)',
  'function register(uint256 id,string uri_,uint256 cap_,bytes32[] hashes)',
  'function distributeSubset(uint256 id,uint256 index,address[] recipients,uint256 mask)',
  'function distribute(uint256 id,uint256 index,address[] recipients)',
  'function batchHash(uint256 id,uint256 index) view returns (bytes32)',
  'function batchMask(uint256 id,uint256 index) view returns (uint256)',
  'function cap(uint256 id) view returns (uint256)',
  'function uri(uint256 id) view returns (string)',
  'function totalSupply(uint256 id) view returns (uint256)',
  'function batchCount(uint256 id) view returns (uint256)',
]);
const deployment = artifact.bytecode as Hex;
export const storage = 'uglydex:recognition:1:v1:';
export const pendingKey = storage + 'pending';
export const contractKey = storage + 'contract';
const capsKey = storage + 'fee-caps';

export function readFeeCaps(): FeeCaps | null {
  const saved = localStorage.getItem(capsKey);
  if (saved === null)
    return parseFeeCaps({
      deployment: DEFAULT_FEE_GWEI,
      airdrop: DEFAULT_FEE_GWEI,
    });
  try {
    return parseFeeCaps(JSON.parse(saved));
  } catch {
    // A damaged preference must never silently replace a lower user limit.
    return null;
  }
}

export function saveFeeCaps(caps: FeeCaps) {
  const inputs = feeInputs(caps);
  if (!parseFeeCaps(inputs)) throw new Error('Invalid gas caps.');
  localStorage.setItem(capsKey, JSON.stringify(inputs));
}

export type Pending = { hash: Hash; label: string; deploy: boolean };
export type Progress = {
  issued: number;
  masks: bigint[];
  uri: string;
  cap: number;
};
export type Plan = {
  snapshot: RecognitionSnapshot;
  cutoff: number;
  id: bigint;
  uri: string;
};

function rpc() {
  const provider = (window as unknown as { ethereum?: EIP1193Provider })
    .ethereum;
  if (!provider)
    throw new Error(
      'Open this page in your wallet browser or enable a browser wallet extension.',
    );
  return {
    provider,
    client: createPublicClient({
      chain: mainnet,
      transport: custom(provider, { retryCount: 0 }),
      cacheTime: 0,
    }),
  };
}
type Session = ReturnType<typeof rpc> & { account: Address };

async function check(session: Session) {
  const { client, provider, account } = session;
  if ((await client.getChainId()) !== 1)
    throw new Error('Switch to Ethereum mainnet and reconnect.');
  const accounts = await provider.request({ method: 'eth_accounts' });
  if (assertSigner(accounts[0] ?? '') !== account)
    throw new Error('Reconnect the owner wallet.');
}

export async function connect(interactive = true) {
  const { provider, client } = rpc();
  const accounts = interactive
    ? await provider.request({ method: 'eth_requestAccounts' })
    : await provider.request({ method: 'eth_accounts' });
  if (!accounts.length)
    throw new Error('Select Connect owner wallet to continue.');
  const account = assertSigner(accounts[0] ?? '');
  const session = { client, provider, account };
  await check(session);
  return session;
}

export async function verifyContract(s: Session, address: Address) {
  await check(s);
  const code = await s.client.getCode({ address });
  if (!code || keccak256(code) !== artifact.runtimeHash)
    throw new Error(
      'This address does not match the verified build of Squigs Recognition Cards.',
    );
  const owner = await s.client.readContract({
    address,
    abi,
    functionName: 'owner',
  });
  if (getAddress(owner) !== s.account)
    throw new Error('This wallet is not the contract owner.');
}

export async function verifyBlock(s: Session, plan: Plan) {
  const { snapshot, cutoff, id } = plan;
  if (
    id <= 0n ||
    !Number.isSafeInteger(cutoff) ||
    cutoff < 1 ||
    (id === 1n && cutoff !== FIRST_CUTOFF)
  )
    throw new Error('Check the edition ID and closing time.');
  validateList(snapshot, cutoff);
  const n = BigInt(snapshot.blockNumber);
  const [final, block, next] = await Promise.all([
    s.client.getBlock({ blockTag: 'finalized' }),
    s.client.getBlock({ blockNumber: n }),
    s.client.getBlock({ blockNumber: n + 1n }),
  ]);
  if (
    final.number < n + 1n ||
    block.hash !== snapshot.blockHash ||
    next.parentHash !== block.hash ||
    block.timestamp !== BigInt(snapshot.timestamp) ||
    next.timestamp < BigInt(cutoff)
  )
    throw new Error(
      'The wallet RPC could not confirm the finalized cutoff. Reload the snapshot.',
    );
}

export async function inspect(
  s: Session,
  address: Address,
  id: bigint,
  snapshot?: RecognitionSnapshot,
): Promise<Progress> {
  await verifyContract(s, address);
  const { client } = s;
  const base = { abi, address, args: [id] as const };
  const [cap, uri, total, n] = await Promise.all([
    client.readContract({ ...base, functionName: 'cap' }),
    client.readContract({ ...base, functionName: 'uri' }),
    client.readContract({ ...base, functionName: 'totalSupply' }),
    client.readContract({ ...base, functionName: 'batchCount' }),
  ]);
  const state = {
    cap: Number(cap),
    uri,
    issued: Number(total),
    masks: [] as bigint[],
  };
  if (!cap || !snapshot || snapshot.cutoff === null) return state;
  const parts = batches(snapshot.recipients);
  if (cap !== BigInt(snapshot.recipients.length) || n !== BigInt(parts.length))
    throw new Error(
      'The registered supply differs from this snapshot. Check the contract and cutoff.',
    );
  state.masks = await Promise.all(
    parts.map(async (part, i) => {
      const query = { abi, address, args: [id, BigInt(i)] as const };
      const [hash, mask] = await Promise.all([
        client.readContract({ ...query, functionName: 'batchHash' }),
        client.readContract({ ...query, functionName: 'batchMask' }),
      ]);
      if (part.hash !== hash || mask > part.full)
        throw new Error(
          'Wallets do not match registered batch ' +
            (i + 1) +
            '. Check the edition and cutoff.',
        );
      return mask;
    }),
  );
  if (state.masks.reduce((sum, m) => sum + countBits(m), 0) !== state.issued)
    throw new Error('On-chain totals changed. Refresh before continuing.');
  return state;
}

export function registerData(plan: Plan, address: Address) {
  const { id, snapshot, uri } = plan;
  if (snapshot.recipients.includes(address.toLowerCase() as Address))
    throw new Error('The card contract cannot receive its own mint.');
  return encodeFunctionData({
    abi,
    functionName: 'register',
    args: [
      id,
      uri,
      BigInt(snapshot.recipients.length),
      batches(snapshot.recipients).map((b) => b.hash),
    ],
  });
}

export function deliverData(
  id: bigint,
  index: number,
  part: ReturnType<typeof batches>[number],
  mask: bigint,
) {
  if (mask <= 0n || mask > part.full)
    throw new Error('No outstanding recipients selected.');
  const args = [id, BigInt(index), part.list] as const;
  return mask === part.full
    ? encodeFunctionData({ abi, functionName: 'distribute', args })
    : encodeFunctionData({
        abi,
        functionName: 'distributeSubset',
        args: [...args, mask],
      });
}

export function readPending(): Pending | null {
  const value = localStorage.getItem(pendingKey);
  if (!value) return null;
  const pending = JSON.parse(value) as Pending;
  if (!/^0x[0-9a-f]{64}$/i.test(pending.hash))
    throw new Error('Check your transaction history before continuing.');
  return pending;
}

export async function readBaseFee(
  client: Pick<Session['client'], 'getBlock' | 'getFeeHistory'>,
): Promise<bigint | null> {
  try {
    const block = await client.getBlock({ blockTag: 'latest' });
    if (block.baseFeePerGas != null)
      return block.baseFeePerGas >= 0n ? block.baseFeePerGas : null;
  } catch {
    // Some mobile providers omit the field or fail to return a full block.
  }
  try {
    const history = await client.getFeeHistory({
      blockCount: 1,
      blockTag: 'latest',
      rewardPercentiles: [],
    });
    // One block gives us the latest base fee followed by the next block's fee.
    const [latest] = history.baseFeePerGas;
    if (history.baseFeePerGas.length === 2 && latest != null && latest >= 0n)
      return latest;
  } catch {
    // An unavailable fee must still block submission.
  }
  return null;
}

export async function submit(
  s: Session,
  label: string,
  report: (p: Pending | null) => void,
  caps: FeeCaps,
  tx?: { to: Address; data: Hex },
) {
  if (readPending())
    throw new Error('Check the previous transaction before continuing.');
  if (tx) await verifyContract(s, tx.to);
  else {
    await check(s);
    if (localStorage.getItem(contractKey))
      throw new Error(
        'A deployment is saved in this browser. Reconnect to it.',
      );
  }
  const data = tx?.data ?? deployment;
  const { client, provider, account } = s;
  let estimate: bigint;
  try {
    estimate = await client.estimateGas({
      account,
      data,
      to: tx?.to,
      value: 0n,
    });
  } catch {
    throw new Error(
      label +
        ' failed simulation. No request was sent. Check the ETH balance and current state. For delivery, try holding back incompatible receivers.',
    );
  }
  // Never rely on the displayed quote for a transaction.
  const phase = tx ? 'airdrop' : 'deployment';
  const cap = caps[phase];
  const { gas, maxFeePerGas, maxPriorityFeePerGas } = feeLimits(
    await readBaseFee(client),
    estimate,
    cap,
  );
  if ((await client.getBalance({ address: account })) < gas * maxFeePerGas)
    throw new Error(
      'The owner wallet needs more ETH for the maximum gas charge.',
    );
  await check(s);
  if (readPending()) throw new Error('Check the pending transaction first.');
  if (readFeeCaps()?.[phase] !== cap)
    throw new Error(
      'Gas caps changed in this browser. Reload and check your caps before retrying.',
    );
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: account,
        ...(tx ? { to: tx.to } : {}),
        chainId: '0x1',
        value: '0x0',
        data,
        gas: numberToHex(gas),
        maxFeePerGas: numberToHex(maxFeePerGas),
        maxPriorityFeePerGas: numberToHex(maxPriorityFeePerGas),
        type: '0x2',
      },
    ],
  });
  const pending = { hash, label, deploy: !tx };
  report(pending);
  localStorage.setItem(pendingKey, JSON.stringify(pending));
  return confirmReceipt(s, pending, report);
}

export async function confirmReceipt(
  s: Session,
  p: Pending,
  report: (p: Pending | null) => void,
) {
  await check(s);
  let receipt;
  for (let i = 0; i < 60; i++) {
    const result = await s.provider.request({
      method: 'eth_getTransactionReceipt',
      params: [p.hash],
    });
    if (result) {
      receipt = result;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  if (!receipt)
    throw new Error(
      'Confirmation is pending. Check the transaction link, then check receipt again.',
    );
  if (
    receipt.transactionHash.toLowerCase() !== p.hash.toLowerCase() ||
    getAddress(receipt.from) !== s.account
  )
    throw new Error('Unexpected receipt. Verify it on Etherscan.');
  const success = BigInt(receipt.status) === 1n;
  const address =
    success && p.deploy && receipt.contractAddress
      ? getAddress(receipt.contractAddress)
      : null;
  if (address) {
    await verifyContract(s, address);
    localStorage.setItem(contractKey, address);
  }
  localStorage.removeItem(pendingKey);
  report(null);
  if (!success)
    throw new Error(p.label + ' reverted. Check the receipt before retrying.');
  if (p.deploy && !address)
    throw new Error(
      'No deployment address in receipt. Check Etherscan before retrying.',
    );
  return address;
}
