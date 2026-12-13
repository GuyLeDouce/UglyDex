import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { canonicalTokens, collectionSets } from '@/domain/dex-catalog';
import { tokenTraits } from '@/domain/dex';
import Exchange from './exchange';
import { tiers } from './rules';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Portal Exchange • Private rehearsal',
  robots: { index: false, follow: false },
};

export default async function Page() {
  if (!(await adminActor())) notFound();
  const pool = canonicalTokens
    .filter((t) => !t.legendary && tiers.includes(t.rarityTier.toLowerCase()))
    .map((t) => ({
      tokenId: t.tokenId,
      og: t.og,
      legendary: t.legendary,
      rarityTier: t.rarityTier.toLowerCase(),
      traits: t.traits,
    }))
    .sort((a, b) => ((a.tokenId * 1597) % 4447) - ((b.tokenId * 1597) % 4447));
  const hand = tiers.flatMap((tier) =>
    [false, true].flatMap((og) =>
      pool.filter((t) => t.og === og && t.rarityTier === tier).slice(0, 2),
    ),
  );
  const seen = new Set(hand.flatMap((t) => tokenTraits(t).map((v) => v.key)));
  const vault = pool
    .filter((t) => !hand.includes(t))
    .slice(0, 50)
    .sort((a, b) => score(b) - score(a));
  function score(t: (typeof pool)[number]) {
    return tokenTraits(t).filter((v) => !seen.has(v.key)).length;
  }
  return (
    <main>
      <Link href="/admin">← Admin</Link>
      <Exchange
        initial={hand}
        stock={vault}
        sets={collectionSets.filter((s) => !s.hidden)}
      />
    </main>
  );
}
