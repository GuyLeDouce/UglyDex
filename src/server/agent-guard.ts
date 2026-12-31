import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  parseTransaction,
  recoverTransactionAddress,
  serializeTransaction,
  keccak256,
  type Hex,
  type Address,
} from 'viem';
import { authHash } from './auth';
import { exactMint, type Plan } from '@/domain/agent';

export async function checkSigned(plan: Plan, address: Address, raw: Hex) {
  const tx = parseTransaction(raw);
  const expected = exactMint(plan, address);
  if (
    tx.type !== 'eip1559' ||
    tx.r === undefined ||
    tx.s === undefined ||
    tx.yParity === undefined ||
    serializeTransaction(expected, {
      r: tx.r,
      s: tx.s,
      yParity: tx.yParity,
    }) !== raw ||
    (
      await recoverTransactionAddress({
        serializedTransaction: raw as `0x02${string}`,
      })
    ).toLowerCase() !== address.toLowerCase()
  )
    throw Error('Signed transaction differs from the approved order.');
  return keccak256(raw);
}
function key() {
  return Buffer.from(authHash('UglyDex/agent/sepolia/v1'), 'hex');
}
export function seal(raw: Hex, id: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([
    iv,
    cipher.update(raw),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64');
}
export function open(blob: string, id: string) {
  const data = Buffer.from(blob, 'base64'),
    cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([
    cipher.update(data.subarray(12, -16)),
    cipher.final(),
  ]).toString() as Hex;
}

// Bind off-chain scheduling constraints to the encrypted payload as well.
export function binding(p: Plan) {
  return p.codeHash
    ? JSON.stringify([
        p.id,
        p.starts,
        p.minutes,
        p.budget,
        p.retries,
        p.codeHash,
        ...(p.fallbackQuantity || p.supplyBuffer || p.priority
          ? [
              'phase8',
              p.quantity,
              p.fallbackQuantity ?? 0,
              p.supplyBuffer ?? 0,
              p.priority ?? '',
            ]
          : []),
        ...(p.gasCeiling ? [p.gasCeiling, p.maxBump ?? 0] : []),
      ])
    : p.gasCeiling
      ? JSON.stringify([p.id, p.gasCeiling, p.maxBump ?? 0])
      : p.id;
}
