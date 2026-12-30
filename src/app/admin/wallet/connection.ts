import type { ConnectedWallet } from '@privy-io/react-auth';
import { createPublicClient, createWalletClient, custom } from 'viem';
import { sepolia } from 'viem/chains';
export async function connect(wallet: ConnectedWallet) {
  await wallet.switchChain(sepolia.id);
  const provider = await wallet.getEthereumProvider();
  const config = { chain: sepolia, transport: custom(provider) };
  const reader = createPublicClient(config);
  if ((await reader.getChainId()) !== sepolia.id) throw Error('Wrong network.');
  return { reader, writer: createWalletClient(config) };
}
