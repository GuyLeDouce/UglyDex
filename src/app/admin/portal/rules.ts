import type { DexToken } from '@/domain/dex';
export const tiers = ['common', 'uncommon', 'rare', 'epic'];
export function permits(out: DexToken, into: DexToken) {
  return (
    out.tokenId !== into.tokenId &&
    !out.legendary &&
    !into.legendary &&
    out.og === into.og &&
    tiers.includes(into.rarityTier) &&
    tiers.indexOf(out.rarityTier) >= tiers.indexOf(into.rarityTier)
  );
}
