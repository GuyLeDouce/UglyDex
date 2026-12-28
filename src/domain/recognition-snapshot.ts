import { zeroAddress, type Address, type Hash } from 'viem';
import { normalizeWallet } from '@/domain/validation';

export type RecognitionSnapshot = {
  cutoff: number | null;
  blockNumber: number;
  blockHash: Hash;
  timestamp: number;
  tokenCount: number;
  /** Tokens at the zero or dead address, before wallet deduplication. */
  excluded: number;
  recipients: Address[];
  /** Subset with on-chain code, including delegated accounts. */
  contracts: Address[];
};

export const squigsCount = 4444;
const deadAddress = '0x000000000000000000000000000000000000dead';

export function recognitionRecipients(owners: Address[]) {
  if (owners.length !== squigsCount) throw new Error('INCOMPLETE_OWNERSHIP');
  const wallets = new Set<Address>();
  let excluded = 0;
  for (const owner of owners) {
    const wallet = normalizeWallet(owner);
    if (wallet === zeroAddress || wallet === deadAddress) excluded++;
    else wallets.add(wallet);
  }
  if (!wallets.size) throw new Error('NO_RECIPIENTS');
  return { recipients: [...wallets].sort(), excluded };
}
