import {
  encodeFunctionData,
  erc721Abi,
  erc1155Abi,
  getAddress,
  isAddress,
  parseEther,
  zeroAddress,
  type Address,
} from 'viem';
export type NFT = {
  contract: Address;
  id: string;
  type: string;
  balance: string;
  name?: string;
  image?: string;
};
export function transfer(from: Address, to: string, amount: string, nft?: NFT) {
  if (
    !isAddress(to) ||
    getAddress(to) === zeroAddress ||
    getAddress(to) === getAddress(from)
  )
    throw Error('Enter another valid recipient address.');
  const recipient = getAddress(to);
  if (!nft) {
    if (!/^\d+(\.\d{1,18})?$/.test(amount) || parseEther(amount) <= 0n)
      throw Error('Enter a positive ETH amount with up to 18 decimals.');
    return { to: recipient, value: parseEther(amount), data: '0x' as const };
  }
  if (!isAddress(nft.contract) || nft.contract === zeroAddress)
    throw Error('Invalid token contract.');
  const args = [from, recipient, BigInt(nft.id)] as const;
  if (nft.type === 'ERC721')
    return {
      to: nft.contract,
      value: 0n,
      data: encodeFunctionData({
        abi: erc721Abi,
        functionName: 'safeTransferFrom',
        args,
      }),
    };
  if (
    nft.type !== 'ERC1155' ||
    !/^\d+$/.test(amount) ||
    BigInt(amount) < 1n ||
    BigInt(amount) > BigInt(nft.balance)
  )
    throw Error('Check the NFT type and available quantity.');
  return {
    to: nft.contract,
    value: 0n,
    data: encodeFunctionData({
      abi: erc1155Abi,
      functionName: 'safeTransferFrom',
      args: [...args, BigInt(amount), '0x'],
    }),
  };
}
