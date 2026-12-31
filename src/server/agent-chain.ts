import 'server-only';
import {
  createPublicClient,
  http,
  fallback,
  keccak256,
  parseAbi,
  type Address,
} from 'viem';
import { sepolia } from 'viem/chains';
import {
  external,
  externalData,
  isProof,
  validProof,
  dropHash,
  dropAbi,
  expires,
  costs,
  type Draft,
} from '@/domain/agent';
export function rpcUrls() {
  const key = process.env.WALLET_ALCHEMY_KEY?.trim();
  return [
    ...(key
      ? ['https://eth-sepolia.g.alchemy.com/v2/' + encodeURIComponent(key)]
      : []),
    'https://ethereum-sepolia-rpc.publicnode.com',
    'https://sepolia.drpc.org',
  ];
}
// A raced validation must never silently switch providers between reads.
export function sepoliaClient(host?: string) {
  const urls = rpcUrls().filter(
    (url) => !host || new URL(url).hostname === host,
  );
  if (!urls.length) throw Error('Unknown Sepolia RPC');
  return createPublicClient({
    chain: sepolia,
    ccipRead: false,
    transport: fallback(
      urls.map((url) =>
        http(url, { retryCount: 0, timeout: 3200, batch: { wait: 0 } }),
      ),
      { retryCount: 0, rank: false },
    ),
    cacheTime: 0,
  });
}
export type NodeClient = ReturnType<typeof sepoliaClient>;
export class RuleError extends Error {}
export async function inspectDrop(
  client: NodeClient,
  address: Address,
  p: Draft,
  liveScan?: Promise<import('@/domain/mission').Scan>,
) {
  const target = { address: p.contract, abi: dropAbi };
  const [chain, code, balance, nonce] = await Promise.all([
    client.getChainId(),
    client.getCode({ address: p.contract }),
    client.getBalance({ address }),
    client.getTransactionCount({ address, blockTag: 'pending' }),
  ]);
  if (chain !== sepolia.id || !code || code === '0x')
    throw new RuleError('Use a deployed contract on Sepolia.');
  const codeHash = keccak256(code);
  if (balance < costs(p).total)
    throw new RuleError('Insufficient Sepolia ETH for price and maximum gas.');
  if (external(p)) {
    if (codeHash === dropHash || ('codeHash' in p && p.codeHash !== codeHash))
      throw new RuleError('Wrong or changed contract code.');
    const selector = externalData(p).slice(2, 10);
    if (!code.toLowerCase().includes(selector) || delegates(code))
      throw new RuleError(
        'Only direct contracts with the selected mint selector are supported.',
      );
    try {
      // scout only resolves after ERC-721 support is confirmed. Always
      // validate the signed proof against the root from this dispatch.
      const scan = await liveScan;
      if (scan && (scan.contract !== p.contract || scan.codeHash !== codeHash))
        throw new RuleError('Changed contract code.');
      if (scan && isProof(p.method) && !scan.root)
        throw Error('Root unavailable');
      const [nft, root] = scan
        ? ([true, scan.root] as const)
        : await Promise.all([
            client.readContract({
              address: p.contract,
              abi: parseAbi([
                'function supportsInterface(bytes4) view returns (bool)',
              ]),
              functionName: 'supportsInterface',
              args: ['0x80ac58cd'],
            }),
            isProof(p.method)
              ? client.readContract({
                  address: p.contract,
                  abi: parseAbi([
                    'function merkleRoot() view returns (bytes32)',
                  ]),
                  functionName: 'merkleRoot',
                })
              : undefined,
          ]);
      if (!nft) throw new RuleError('Choose an ERC-721 contract.');
      if (isProof(p.method) && (!root || !validProof(address, p.proof!, root)))
        throw new RuleError(
          'Proof does not match this wallet and merkleRoot().',
        );
    } catch (e) {
      if (e instanceof RuleError) throw e;
      throw Error('RPC could not verify ERC-721 support or merkleRoot().');
    }
    return { nonce, codeHash, balance, remaining: null };
  }
  if (codeHash !== dropHash)
    throw new RuleError(
      'Use the verified Ugly Agent Field Test contract on Sepolia.',
    );
  const [creator, opens, closes, minted] = await Promise.all([
    client.readContract({ ...target, functionName: 'creator' }),
    client.readContract({ ...target, functionName: 'opens' }),
    client.readContract({ ...target, functionName: 'closes' }),
    client.readContract({ ...target, functionName: 'minted' }),
  ]);
  if (creator.toLowerCase() !== address.toLowerCase())
    throw new RuleError('This wallet is not on the test allowlist.');
  if (minted + BigInt(p.quantity) > 24n)
    throw new RuleError('Insufficient supply.');
  if (p.starts < Number(opens) || expires(p) > Number(closes))
    throw new RuleError(
      'Choose a time between ' +
        new Date(Number(opens) * 1000).toISOString() +
        ' and ' +
        new Date(Number(closes) * 1000).toISOString() +
        '.',
    );
  return {
    nonce,
    balance,
    codeHash: codeHash as `0x${string}`,
    remaining: 24 - Number(minted),
  };
}
// Conservative filter for delegatecall and callcode. Skip PUSH immediate data.
export function delegates(code: string) {
  for (let i = 2; i < code.length; i += 2) {
    const op = parseInt(code.slice(i, i + 2), 16);
    if (op === 244 || op === 242) return true;
    if (op >= 96 && op <= 127) i += 2 * (op - 95);
  }
  return false;
}
