import 'server-only';
import {
  createPublicClient,
  getAddress,
  http,
  parseAbi,
  zeroAddress,
  type Address,
} from 'viem';
import { mainnet } from 'viem/chains';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { readEnv } from '@/server/env';

const validator = '0x721C008fdff27BF06E7E123956E2Fe03B63342e3';
const whitelist = '0x00721CE73fDE1e57A9048E0e19B7ee7c8D3F10E3';
const operators = [
  '0x9A1D00bEd7CD04BCDA516d721A596eb22Aac6834',
  '0x9A1D001670C8b17F8B7900E8d7a41e785B3F0515',
  '0x9a1D00000000fC540e2000560054812452eB5366',
  '0x0E00009d00d1000069ed00A908e00081F5006008',
]
  .map((a) => a.toLowerCase())
  .sort();
const abi = parseAbi([
  'function owner() view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
  'function getTransferValidator() view returns (address)',
  'function getCollectionSecurityPolicy(address) view returns (uint8,uint48,address,uint8,uint16,uint16)',
  'function getListAccounts(uint48,uint8) view returns (address[])',
  'function boundRuleset(uint8) view returns (address)',
]);
export async function inspect(
  owner: Address,
  treasury: Address,
  ids: number[],
) {
  const url = readEnv().ETH_RPC_URL;
  if (
    !url ||
    !ids.length ||
    ids.length > 100 ||
    ids.some((id) => !Number.isInteger(id) || id < 1 || id > 4444) ||
    new Set(ids).size !== ids.length
  )
    return null;
  try {
    const client = createPublicClient({
      chain: mainnet,
      transport: http(url, {
        retryCount: 0,
        timeout: 8000,
        fetchOptions: { cache: 'no-store' },
      }),
    });
    const [chain, block] = await Promise.all([
      client.getChainId(),
      client.getBlock({ blockTag: 'latest' }),
    ]);
    if (chain !== 1 || block.number === null) return null;
    const nft = { address: SQUIGS_CONTRACT, abi } as const;
    const policy = { address: validator, abi } as const;
    const options = { blockNumber: block.number, allowFailure: false } as const;
    const [actualOwner, active, balance, settings, ruleset, accounts] =
      await client.multicall({
        ...options,
        contracts: [
          { ...nft, functionName: 'owner' },
          { ...nft, functionName: 'getTransferValidator' },
          { ...nft, functionName: 'balanceOf', args: [treasury] },
          {
            ...policy,
            functionName: 'getCollectionSecurityPolicy',
            args: [SQUIGS_CONTRACT],
          },
          { ...policy, functionName: 'boundRuleset', args: [0] },
          { ...policy, functionName: 'getListAccounts', args: [0, 1] },
        ],
      });
    const holdings = await client.multicall({
      blockNumber: block.number,
      contracts: ids.map(
        (id) =>
          ({ ...nft, functionName: 'ownerOf', args: [BigInt(id)] }) as const,
      ),
    });
    const missing = ids.filter(
      (_, i) =>
        holdings[i].status !== 'success' || holdings[i].result !== treasury,
    );
    const [rule, list, custom, flags, extra, tokenType] = settings;
    const matches =
      actualOwner === owner &&
      active === getAddress(validator) &&
      ruleset === getAddress(whitelist) &&
      rule === 0 &&
      Number(list) === 0 &&
      custom === zeroAddress &&
      flags === 0 &&
      extra === 0 &&
      tokenType === 0 &&
      accounts
        .map((a) => a.toLowerCase())
        .sort()
        .join() === operators.join();
    return {
      block: String(block.number),
      time: Number(block.timestamp) * 1000,
      actualOwner,
      active,
      balance: String(balance),
      missing,
      rule,
      list: String(list),
      flags,
      extra,
      tokenType,
      ruleset,
      accounts,
      matches,
      inventory: balance === BigInt(ids.length) && !missing.length,
    };
  } catch {
    return null;
  }
}
