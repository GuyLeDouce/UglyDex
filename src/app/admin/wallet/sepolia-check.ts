import {
  getContractAddress,
  keccak256,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import artifact from '../../../../contracts/wallet-test/sepolia.json';

export function testWallet(address: Address) {
  return (
    getContractAddress({ from: address, nonce: 1n }) ===
    '0x4888214F972f7F2AD4B2fCb5A0eA0dCA81d65149'
  );
}
export function testDeployment(address: Address, chain: number, nonce: number) {
  const data = artifact.data as Hex;
  if (
    !testWallet(address) ||
    chain !== 11155111 ||
    nonce !== 1 ||
    keccak256(data) !==
      '0xc250a73e5c77e5cea9a43c9a4c9ac3121a0f8858f44ed17793a07914eb05a958'
  )
    throw Error(
      'Test deployment unavailable for this account, network or nonce.',
    );
  return { data, nonce, value: 0n };
}
export function checkBudget(
  gas: bigint,
  maxFeePerGas: bigint,
  balance: bigint,
) {
  const limit = (gas * 12n) / 10n;
  const maximum = limit * maxFeePerGas;
  if (
    gas <= 0n ||
    limit > 16777216n ||
    maximum > parseEther('0.005') ||
    balance < maximum
  )
    throw Error('Test gas exceeds the available balance or safety limit.');
  return { limit, maximum };
}
