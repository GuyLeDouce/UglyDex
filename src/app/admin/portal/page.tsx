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
  const ids = new Set(
    (process.env.PORTAL_REHEARSAL_IDS ?? '')
      .split(',')
      .filter((id) => /^[1-9][0-9]{0,3}$/.test(id))
      .map(Number),
  );
  const vault = pool.filter((t) => ids.has(t.tokenId));
  if (!vault.length || vault.length !== ids.size)
    return <main>Vault snapshot unavailable. Rehearsal paused.</main>;
  const hand = tiers.flatMap((tier) =>
    [false, true].flatMap((og) =>
      pool
        .filter(
          (t) => !ids.has(t.tokenId) && t.og === og && t.rarityTier === tier,
        )
        .slice(0, 2),
    ),
  );
  const seen = new Set(hand.flatMap((t) => tokenTraits(t).map((v) => v.key)));
  vault.sort((a, b) => score(b) - score(a));
  function score(t: (typeof pool)[number]) {
    return tokenTraits(t).filter((v) => !seen.has(v.key)).length;
  }
  return (
    <main>
      <Link href="/admin">← Admin</Link> ·{' '}
      <Link href="/admin/portal/manage">Portal Administration</Link>
      <Exchange
        initial={hand}
        stock={vault}
        sets={collectionSets.filter((s) => !s.hidden)}
      />
    </main>
  );
}
