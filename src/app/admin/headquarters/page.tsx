import { Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { currentSession } from '@/server/auth';
import { claimPortalViewer, claimPortalQuote } from '@/server/claim-portal';
import { charmBalance } from '@/server/drip-sync';
import { arcadeAccess } from '@/server/arcade-bridge';
import { mawPilotView } from '@/server/arcade-maw-pilot';
import { currentCollectionScope } from '@/server/collections';
import { db } from '@/server/db';
import { favoriteTokenIds } from '@/server/favorites';
import { squigArtwork } from '@/domain/assets';
import { Artwork } from '@/components/artwork';
import {
  Hero,
  Favorites,
  Goals,
  Discover,
  Journey,
  City,
} from '@/components/headquarters';
import './preview.css';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Collector home preview | UglyDex',
  robots: { index: false, follow: false },
};
const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });

async function Rewards({ id }: { id: string }) {
  const actor = await claimPortalViewer().catch(() => null);
  if (
    !actor ||
    actor.id !== id ||
    !actor.discord ||
    !actor.discordTrackingConsent
  ) {
    return (
      <Link className="ug-reward" href="/settings/wallets">
        <strong>Unlock $CHARM</strong>
        <span>
          Sign in with Discord and enable reward tracking to see what your
          Squigs have earned.
        </span>
        <b>Review connections →</b>
      </Link>
    );
  }
  const [quote, balance] = await Promise.all([
    claimPortalQuote().catch(() => null),
    charmBalance(id, false).catch(() => null),
  ]);
  return (
    <>
      <Link className="ug-reward" href="/claim" prefetch={false}>
        <Image src="/claim/charm-coin.webp" alt="" width={56} height={56} />
        <small>Ready to claim</small>
        <strong>
          {quote
            ? format.format(quote.claimableAmount) + ' $CHARM'
            : 'Quote unavailable'}
        </strong>
        <span>Exchange claimed $CHARM for Arcade credits.</span>
        <b>{quote?.claimableAmount ? 'Review claim' : 'Open Claim Portal'} →</b>
      </Link>
      <Link href="/charm" prefetch={false}>
        <small>DRIP balance</small>
        <strong>
          {balance?.balance != null
            ? format.format(Number(balance.balance)) + ' $CHARM'
            : 'Unavailable'}
        </strong>
        <span>{balance?.stale ? 'Update pending' : 'Your claimed points'}</span>
        <b>View balance →</b>
      </Link>
    </>
  );
}
async function Credits({ id }: { id: string }) {
  const access = await arcadeAccess().catch(() => null);
  const wallet =
    access?.collectorId === id
      ? await mawPilotView(access).catch(() => null)
      : null;
  return (
    <Link href={access ? '/arcade' : '/settings/wallets'} prefetch={false}>
      <small>Ugly Arcade</small>
      <strong>
        {wallet
          ? format.format(wallet.balanceUnits / 100) + ' credits'
          : 'Real credits unavailable'}
      </strong>
      <span>Practice credits are separate.</span>
      <b>{access ? 'Enter Arcade' : 'Check access'} →</b>
    </Link>
  );
}
async function Shelf({ id }: { id: string }) {
  const rows = await db().squig.findMany({
    where: await currentCollectionScope(id),
    orderBy: { tokenId: 'asc' },
    select: { tokenId: true },
    take: 6,
  });
  if (!rows.length)
    return (
      <Link href="/settings/wallets">
        Connect a wallet to see your Squigs →
      </Link>
    );
  const single = rows.length === 1;
  if (!single && (await favoriteTokenIds(id)).length)
    return <Favorites id={id} />;
  return (
    <section>
      <h2>{single ? 'Meet your Squig' : 'Your Squigs'}</h2>
      <div className={single ? 'ug-single' : 'ug-shelf'}>
        {rows.map(({ tokenId }) => (
          <Link key={tokenId} href={'/squig/' + tokenId}>
            <Artwork
              src={squigArtwork(tokenId)}
              alt={'Squig #' + tokenId}
              sizes="180px"
            />
            <div>
              <strong>Squig #{tokenId}</strong>
              {single && <p>Explore its traits, past owners and milestones.</p>}
              <b>Open passport →</b>
            </div>
          </Link>
        ))}
      </div>
      {!single && (
        <Link href="/collection">
          View collection and choose up to six favourites →
        </Link>
      )}
    </section>
  );
}
const destinations = [
  ['/collection/dex', 'Field Guide', 'See which traits you’ve discovered.'],
  ['/collection/sets', 'Sets', 'Find the pieces you’re missing.'],
  ['/me/achievements', 'Achievements', 'Explore your unlocked badges.'],
  ['/thread', 'Community', 'See what other collectors are up to.'],
  ['/collectors', 'Leaderboards', 'Compare Field Guide mastery.'],
  [
    '/squigs/listings?sort=sets-desc',
    'Listed Squigs',
    'Browse OpenSea listings.',
  ],
];
export default async function Preview() {
  if (!(await adminActor())) notFound();
  const session = await currentSession();
  if (!session) notFound();
  const id = session.collectorId;
  return (
    <div className="collector-hq ug-preview">
      <nav aria-label="Preview">
        <Link href="/admin">← Admin</Link> · Private preview ·{' '}
        <Link href="/">Current home ↗</Link>
      </nav>
      <Hero id={id} />
      <section>
        <h2>Your Ugly Wallet</h2>
        <div className="ug-wallet">
          <Suspense fallback={<p>Checking rewards…</p>}>
            <Rewards id={id} />
          </Suspense>
          <Suspense fallback={<p>Checking credits…</p>}>
            <Credits id={id} />
          </Suspense>
        </div>
      </section>
      <Shelf id={id} />
      <Goals id={id} />
      <Suspense fallback={<p>Checking listings…</p>}>
        <Discover id={id} />
      </Suspense>
      <section>
        <h2>Explore Ugly Labs</h2>
        <Link className="ug-lobby" href="/arcade" prefetch={false}>
          <Image
            src="/arcade/minefield/portal-hunt-collection.webp"
            alt=""
            fill
            sizes="100vw"
          />
          <strong>Ugly Arcade →</strong>
          <span>Play Squig Portal Hunt and more</span>
        </Link>
        <div className="ug-links">
          {destinations.map(([href, title, description]) => (
            <Link href={href} key={href}>
              <b>{title} →</b>
              <span>{description}</span>
            </Link>
          ))}
        </div>
      </section>
      <div className="hq-lower">
        <Journey id={id} />
        <City />
      </div>
    </div>
  );
}
