import 'server-only';
import { isAddress } from 'viem';

export const adminLoginStatement =
  'Sign in to UglyDex as an administrator. This does not create a wallet or authorize a transaction.';

export function adminWallets(raw = process.env.ADMIN_WALLET_ADDRESSES ?? '') {
  const addresses = raw.split(',').map((value) => value.trim());
  if (!addresses.every((value) => isAddress(value))) return [];
  return addresses.map((value) => value.toLowerCase());
}
