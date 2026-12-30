import 'server-only';
import {
  createPublicClient,
  http,
  keccak256,
  parseEther,
  type Address,
} from 'viem';
import { sepolia } from 'viem/chains';
import { dropHash, dropAbi, expires, costs, type Draft } from '@/domain/agent';
export function sepoliaClient() {
  const key = process.env.WALLET_ALCHEMY_KEY?.trim();
  return createPublicClient({
    chain: sepolia,
    transport: http(
      key
        ? 'https://eth-sepolia.g.alchemy.com/v2/' + encodeURIComponent(key)
        : 'https://ethereum-sepolia-rpc.publicnode.com',
      { retryCount: 0, timeout: 7500, batch: true },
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
) {
  const target = { address: p.contract, abi: dropAbi };
  const [chain, code] = await Promise.all([
    client.getChainId(),
    client.getCode({ address: p.contract }),
  ]);
  if (chain !== sepolia.id || !code || keccak256(code) !== dropHash)
    throw new RuleError(
      'Use the verified Ugly Agent Field Test contract on Sepolia.',
    );
  const [creator, opens, closes, minted, balance, nonce] = await Promise.all([
    client.readContract({ ...target, functionName: 'creator' }),
    client.readContract({ ...target, functionName: 'opens' }),
    client.readContract({ ...target, functionName: 'closes' }),
    client.readContract({ ...target, functionName: 'minted' }),
    client.getBalance({ address }),
    client.getTransactionCount({ address, blockTag: 'pending' }),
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
  if (balance < costs(p).total || balance < parseEther(p.price))
    throw new RuleError('Insufficient Sepolia ETH for price and maximum gas.');
  return { nonce, remaining: 24 - Number(minted) };
}
