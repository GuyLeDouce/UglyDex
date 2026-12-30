import { describe, it, expect } from 'vitest';
import { zeroAddress, parseEther } from 'viem';
import { testDeployment, checkBudget } from '@/app/admin/wallet/sepolia-check';
describe('Sepolia wallet test', () => {
  it('rejects an unrelated signer, independent of chain and nonce', () => {
    expect(() => testDeployment(zeroAddress, 11155111, 1)).toThrow();
  });
  it('limits deployment gas and spend', () => {
    expect(checkBudget(13129701n, 500000n, parseEther('0.45')).limit).toBe(
      15755641n,
    );
    expect(() =>
      checkBudget(13129701n, 500000000n, parseEther('0.45')),
    ).toThrow();
    expect(() => checkBudget(13129701n, 500000n, 0n)).toThrow();
    expect(() => checkBudget(17000000n, 1n, parseEther('0.45'))).toThrow();
  });
});
