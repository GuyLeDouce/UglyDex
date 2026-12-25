import { Miracle } from './miracle';
import { christmasGift, miracleEnd } from '@/server/claim-portal';
import { cache, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { claimPortalViewer, claimPortalQuote } from '@/server/claim-portal';
import { charmBalance } from '@/server/drip-sync';
import { arcadeAccess } from '@/server/arcade-bridge';
import { mawPilotView } from '@/server/arcade-maw-pilot';
import { Carousel } from './carousel';
import {
  cardSelect,
  cardsWithBadges,
  currentCollectionScope,
} from '@/server/collections';
import { db } from '@/server/db';
import { favoriteTokenIds } from '@/server/favorites';
import { squigArtwork } from '@/domain/assets';
import { Artwork } from '@/components/artwork';
import {
  Hero,
  Goals,
  Discover,
  Journey,
  City,
} from '@/components/headquarters';
import { Showcase } from './motion';
import './preview.css';
const format = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 });

async function Rewards({ id }: { id: string }) {
  const actor = await claimPortalViewer().catch(() => null);
  if (
    !actor ||
    actor.id !== id ||
    !actor.discord ||
    !actor.discordTrackingConsent
  ) {
    return <Disconnected />;
  }
  const [quote, balance] = await Promise.all([
    claimPortalQuote().catch(() => null),
    charmBalance(id, false).catch(() => null),
  ]);
  return (
    <>
      <Link className="ug-reward" href="/claim" prefetch={false}>
        <Image
          src="/claim/charm-coin.webp"
          alt=""
          width={56}
          height={56}
          unoptimized
          loading="eager"
        />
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
const walletAccess = cache(() => arcadeAccess().catch(() => null));
async function Credits({ id }: { id: string }) {
  const access = await walletAccess();
  const wallet =
    access?.collectorId === id
      ? await mawPilotView(access).catch(() => null)
      : null;
  return (
    <Link href="/arcade" prefetch={false}>
      <small>Ugly Arcade</small>
      <strong>
        {wallet
          ? format.format(wallet.balanceUnits / 100) + ' credits'
          : 'Play for free'}
      </strong>
      <span>Practice credits are separate.</span>
      <b>{access ? 'Enter Arcade' : 'Play as guest'} →</b>
    </Link>
  );
}
async function Shelf({ id }: { id: string }) {
  const ids = await favoriteTokenIds(id);
  const scope = await currentCollectionScope(id);
  const selected = ids.length
    ? await db().squig.findMany({
        where: { AND: [scope, { tokenId: { in: ids } }] },
        select: cardSelect,
        take: 6,
      })
    : [];
  selected.sort((a, b) => ids.indexOf(a.tokenId) - ids.indexOf(b.tokenId));
  const pinned = selected.map((row) => row.tokenId);
  const others =
    selected.length < 6
      ? await db().squig.findMany({
          where: pinned.length
            ? { AND: [scope, { tokenId: { notIn: pinned } }] }
            : scope,
          orderBy: { tokenId: 'asc' },
          select: cardSelect,
          take: 6 - selected.length,
        })
      : [];
  const rows = [...selected, ...others];
  if (!rows.length)
    return (
      <section className="hq-favorites">
        <h2>Your favourite Squigs</h2>
        <div className="hq-invitation">
          <strong>Save a place for your favourites.</strong>
          <p>
            Connect a wallet and choose up to six Squigs from your collection.
          </p>
          <Link href="/settings/wallets">Manage wallets →</Link>{' '}
          <Link href="/collection">Choose my Squigs →</Link>
        </div>
      </section>
    );
  const cards = await cardsWithBadges(rows);
  return (
    <section className="hq-favorites">
      <div className="hq-title">
        <h2>Your favourite Squigs</h2>
        <Link href="/collection">
          {pinned.length ? 'Manage favourites' : 'Choose my Squigs'} →
        </Link>
      </div>
      {others.length > 0 && (
        <p className="hq-sub">
          {pinned.length
            ? 'Favourites first, followed by other Squigs you own.'
            : 'Showing your owned Squigs. Tap a heart to choose a favourite.'}
        </p>
      )}
      <Carousel
        key={rows.map((row) => row.tokenId).join(',')}
        cards={cards}
        favorites={pinned}
        editable
      />
    </section>
  );
}
export function Gallery({ rows }: { rows: { tokenId: number }[] }) {
  const single = rows.length === 1;
  return (
    <section>
      <h2>{single ? 'Meet your Squig' : 'Your Squigs'}</h2>
      <div className={single ? 'ug-single' : 'ug-shelf'}>
        {rows.map(({ tokenId }) => (
          <Link prefetch={false} key={tokenId} href={'/squig/' + tokenId}>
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
export async function Explore({
  simulation = false,
}: {
  simulation?: boolean;
}) {
  const canPlay = simulation || !!(await walletAccess());
  return (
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
        <span>
          {canPlay ? 'Play Squig Portal Hunt and more' : 'Play free as a guest'}
        </span>
      </Link>
      <div className="ug-links">
        {destinations.map(([href, title, description], index) => (
          <Link prefetch={false} href={href} key={href}>
            <div className="ug-stamp">
              <Artwork
                src={squigArtwork([390, 1250, 2896, 3400, 2313, 856][index])}
                alt=""
                sizes="90px"
              />
            </div>
            <b>{title} →</b>
            <span>{description}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
async function unwrapGift(checkOnly: boolean) {
  'use server';
  return christmasGift(checkOnly ? 'miracleStatus' : 'miracle');
}

async function Christmas() {
  const state = await christmasGift('miracleStatus');
  if (typeof state !== 'string' || state === 'expired' || state === 'paid') return null;
  return <Miracle initial={state} claim={unwrapGift} remaining={miracleEnd - Date.now()} end={miracleEnd} />;
}

export function CollectorHome({
  id,
  children,
}: {
  id: string;
  children?: React.ReactNode;
}) {
  return (
    <Showcase>
      {children}
      <Suspense fallback={null}>
        <Christmas />
      </Suspense>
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
      <Explore />
      <div className="hq-lower">
        <Journey id={id} />
        <City />
      </div>
    </Showcase>
  );
}

export function Disconnected() {
  return (
    <Link prefetch={false} className="ug-reward" href="/settings/wallets">
      <Image
        src="/claim/charm-coin.webp"
        alt=""
        width={56}
        height={56}
        unoptimized
        loading="eager"
      />
      <strong>Unlock $CHARM</strong>
      <span>
        Sign in with Discord and enable reward tracking to see what your Squigs
        have earned.
      </span>
      <b>Review connections →</b>
    </Link>
  );
}
