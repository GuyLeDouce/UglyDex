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
import { Carousel } from './carousel';
import {
  cardSelect,
  cardsWithBadges,
  catalogScope,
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
import {
  canonicalTokens,
  collectionSets,
  traitCatalog,
} from '@/domain/dex-catalog';
import { completion, evaluateSet, tokenTraits } from '@/domain/dex';
import { artworkUrl } from '@/domain/artwork-delivery';
import { CollectorCardFace } from '@/components/collector-card-face';
import { collectorCardPresentation } from '@/server/sharing';
import { Showcase } from './motion';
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
      <Link href="/settings/wallets">
        Connect a wallet to see your Squigs →
      </Link>
    );
  const cards = await cardsWithBadges(rows);
  return (
    <section className="hq-favorites">
      <div className="hq-title">
        <h2>
          {others.length
            ? rows.length === 1
              ? 'Your Squig'
              : 'Your Squigs'
            : 'Your favourite Squigs'}
        </h2>
        <Link href="/collection">Manage favourites →</Link>
      </div>
      <Carousel
        key={rows.map((row) => row.tokenId).join(',')}
        cards={cards}
        favorites={pinned}
      />
    </section>
  );
}
async function SampleWheel({ tokenId }: { tokenId: number }) {
  const rows = await db().squig.findMany({
    where: { ...catalogScope, tokenId },
    select: cardSelect,
    take: 1,
  });
  const cards = await cardsWithBadges(rows);
  if (!cards.length) return null;
  return (
    <section>
      <h2>Your Squig</h2>
      <Carousel key={tokenId} cards={cards} favorites={[]} simulation />
    </section>
  );
}
function Gallery({ rows }: { rows: { tokenId: number }[] }) {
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
function Explore() {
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
        <span>Play Squig Portal Hunt and more</span>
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
const home = '/admin/headquarters';
function FirstCollector({ selected }: { selected?: string }) {
  const choices = canonicalTokens.filter((t) => !t.legendary && !t.og);
  const index = Math.max(
    0,
    choices.findIndex((t) => String(t.tokenId) === (selected || '2313')),
  );
  const token = choices[index];
  const next = choices[(index + 1) % choices.length];
  const traits = tokenTraits(token).length;
  const sets = collectionSets
    .filter((s) => !s.hidden)
    .map((s) => ({ ...s, ...evaluateSet(s, [token]) }));
  const historical = sets.filter((s) => s.mode === 'HISTORICAL_DISCOVERY');
  const completed = historical.filter((s) => s.complete).length;
  const current = sets.filter(
    (s) => s.mode === 'CURRENT_HOLDING' && s.complete,
  ).length;
  const score = completion(
    1,
    traits,
    traitCatalog.length,
    completed,
    historical.length,
    1,
  );
  const goals = sets
    .filter((s) => !s.complete && s.progress > 0)
    .sort((a, b) => b.progress / b.required - a.progress / a.required)
    .slice(0, 3);
  const art = artworkUrl(token.tokenId, 384);
  const card = collectorCardPresentation(
    { slug: 'first-squig', isPublic: false },
    'New Collector',
    null,
    null,
    null,
  );
  card.collectorCard = {
    avatar: art,
    avatarTokenId: token.tokenId,
    completion: score.overall,
    discovered: 1,
    traits,
    historicalSets: completed,
    achievements: null,
    level: 1,
  };
  return (
    <Showcase>
      <nav aria-label="Preview">
        <Link href={home} prefetch={false}>
          ← My collector view
        </Link>{' '}
        ·{' '}
        <Link
          href={home + '?view=first&token=' + next.tokenId}
          prefetch={false}
        >
          Try another Squig →
        </Link>
        <p>Day one · One Squig · Discord disconnected · Read-only simulation</p>
      </nav>
      <div className="collector-hq ug-preview" inert>
        <section className="hq-hero" aria-label="Collector identity">
          <div className="hq-intro">
            <p className="hq-kicker">Collector headquarters</p>
            <h1>New Collector</h1>
            <p className="hq-byline">Holder · Collector since today</p>
            <div className="hq-level">
              <strong>Level 1</strong>
              <p>Your first Squig is in the Field Guide.</p>
            </div>
            <div className="hq-actions">
              <span className="button primary">My collection →</span>
              <span className="button">Share collector card</span>
            </div>
            <span className="hq-profile">View my profile ↗</span>
          </div>
          <div className="hq-vault">
            <div className="hq-card">
              <div className="thread-collector-card">
                <div>
                  <CollectorCardFace card={card} artwork={art} />
                </div>
              </div>
            </div>
          </div>
        </section>
        <section className="hq-overview" aria-label="Collection overview">
          <div>
            <strong>1</strong>
            <span>Currently held</span>
            <small>0 OG · 0 Legendary</small>
          </div>
          <div>
            <strong>{score.overall.toFixed(1)}%</strong>
            <span>Field Guide mastery</span>
          </div>
          <div>
            <strong>
              {traits}
              <i> / {traitCatalog.length}</i>
            </strong>
            <span>Traits discovered</span>
            <small>{score.trait.toFixed(1)}% of the catalog</small>
          </div>
          <div>
            <strong>{current}</strong>
            <span>Current sets</span>
            <small>{completed} historical sets</small>
          </div>
        </section>
        <section>
          <h2>Your Ugly Wallet</h2>
          <div className="ug-wallet">
            <Disconnected />
            <Link href="/settings/wallets" prefetch={false}>
              <small>Ugly Arcade</small>
              <strong>Real credits unavailable</strong>
              <span>Practice credits are separate.</span>
              <b>Check access →</b>
            </Link>
          </div>
        </section>
        <Gallery rows={[token]} />
      </div>
      <SampleWheel tokenId={token.tokenId} />
      <div className="collector-hq ug-preview" inert>
        {goals.length > 0 && (
          <section>
            <h2>Your next milestones</h2>
            <div className="hq-goals">
              {goals.map((g) => (
                <div className="hq-goal" key={g.key}>
                  <div>
                    <small>
                      {g.mode === 'CURRENT_HOLDING'
                        ? 'Current set'
                        : 'Historical set'}
                    </small>
                    <h3>{g.name}</h3>
                    <p>{g.description}</p>
                    <progress value={g.progress} max={g.required} />
                    <b>
                      {g.progress} / {g.required}
                    </b>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        <Explore />
        <section>
          <h2>Your journey</h2>
          <p>
            Today · Discovered Squig #{token.tokenId} and {traits} traits.
          </p>
        </section>
      </div>
    </Showcase>
  );
}
export default async function Preview({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; token?: string }>;
}) {
  if (!(await adminActor())) notFound();
  const session = await currentSession();
  if (!session) notFound();
  const params = await searchParams;
  if (params.view === 'first')
    return <FirstCollector selected={params.token} />;
  const id = session.collectorId;
  return (
    <Showcase>
      <nav aria-label="Preview">
        <Link href="/admin">← Admin</Link> · Private preview ·{' '}
        <Link href="/">Current home ↗</Link>{' '}
        <Link
          className="button primary"
          prefetch={false}
          href={home + '?view=first'}
        >
          Preview new collector · 1 Squig →
        </Link>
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
      <Explore />
      <div className="hq-lower">
        <Journey id={id} />
        <City />
      </div>
    </Showcase>
  );
}

function Disconnected() {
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
