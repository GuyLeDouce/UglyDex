import { Wardrobe } from './city/wardrobe';
import { cityEnabled } from '@/server/city';
import { Suspense, cache } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { db } from '@/server/db';
import {
  publicNameSelect,
  publicCollectorName,
} from '@/server/public-collector-name';
import { collectorHandle } from '@/domain/profile';
import { collectorAvatar } from '@/server/collector-avatar';
import { collectorCardPresentation } from '@/server/sharing';
import { dexView } from '@/server/dex';
import { progressionView } from '@/server/progression';
import { favoriteTokenIds } from '@/server/favorites';
import {
  cardSelect,
  cardsWithBadges,
  catalogScope,
} from '@/server/collections';
import { headquartersStandings } from '@/server/community';
import {
  firstSquigHeldAt,
  holdingCounts,
  nextMilestones,
  opportunities,
  journey,
} from '@/server/headquarters';
import { CollectorCardFace } from './collector-card-face';
import { CollectionGrid } from './collection-grid';
import { Artwork } from './artwork';
import { openSeaListings } from '@/server/opensea';
import { squigOpenSeaUrl } from '@/domain/opensea';
import { squigArtwork } from '@/domain/assets';
import { artworkUrl } from '@/domain/artwork-delivery';
import './headquarters.css';

const identity = cache((id: string) =>
  db().collector.findUniqueOrThrow({
    where: { id },
    select: {
      ...publicNameSelect,
      id: true,
      avatar: true,
      isPublic: true,
    },
  }),
);
const guide = cache(async (id: string) => {
  const d = await dexView(id);
  return d?.status === 'ready' ? d : null;
});
const progress = cache(async (id: string) => {
  const p = await progressionView('COLLECTOR', id);
  return p?.status === 'ready' ? p : null;
});
const standings = cache(async () => {
  try {
    return await headquartersStandings();
  } catch {
    return null;
  }
});
const scoreFormat = (n: number) => n.toLocaleString('en-US');
const date = (v: string | Date) =>
  new Date(v).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    day: 'numeric',
    timeZone: 'UTC',
  });
function Skeleton({ name }: { name: string }) {
  return (
    <div className="hq-loading" aria-label={name + ' loading'} aria-busy="true">
      <span />
      <span />
    </div>
  );
}
function Title({
  children,
  href,
  link,
}: {
  children: React.ReactNode;
  href?: string;
  link?: string;
}) {
  return (
    <div className="hq-title">
      <h2>{children}</h2>
      {href && <Link href={href}>{link} →</Link>}
    </div>
  );
}
async function Rank({ id }: { id: string }) {
  const r = (await standings())?.rows.find((row) => row.id === id);
  return r?.rank ? (
    <Link href="/collectors">
      Mastery rank #{r.rank}
      {r.pending ? ' · updating' : ''}
    </Link>
  ) : null;
}

export async function Hero({ id }: { id: string }) {
  const [c, d, p, held, firstHeldAt] = await Promise.all([
    identity(id),
    guide(id),
    progress(id),
    holdingCounts(id),
    firstSquigHeldAt(id),
  ]);
  const avatar = await collectorAvatar(id, c.avatar),
    card = collectorCardPresentation(c, publicCollectorName(c), avatar, d, p);
  const city = await cityEnabled();
  const honours = p?.cards
    .filter((card) => card.unlocked && card.badge.status === 'earned')
    .sort(
      (x, y) =>
        Number(p.featured.includes(y.name)) -
          Number(p.featured.includes(x.name)) ||
        (y.at ?? '').localeCompare(x.at ?? ''),
    )
    .slice(0, 3);
  const name = c.displayName || collectorHandle(c.slug);
  return (
    <>
      <section className="hq-hero" aria-label="Collector identity">
        <div className="hq-intro">
          <p className="hq-kicker">Collector headquarters</p>
          <h1>{name}</h1>
          {city && (
            <div className="uc-honours">
              <strong>
                {held.owned >= 100 ? 'Infestation' : (p?.title ?? 'Collector')}{' '}
                · {held.owned} Squigs
              </strong>
              {honours?.map(
                (card) =>
                  card.badge.status === 'earned' && (
                    <Link
                      href="/me/achievements"
                      title={card.name}
                      key={card.key}
                    >
                      <Image
                        src={card.badge.url}
                        alt={card.name}
                        unoptimized
                        width={42}
                        height={42}
                      />
                    </Link>
                  ),
              )}
            </div>
          )}
          <p className="hq-byline">
            {p?.title && <strong>{p.title} · </strong>}
            {firstHeldAt
              ? 'Collector since ' + date(firstHeldAt)
              : 'Squigs collector'}
          </p>
          {p && (
            <div className="hq-level">
              <div>
                <strong>Level {p.level}</strong>
                <span>{BigInt(p.xp).toLocaleString('en-US')} XP</span>
              </div>
              <progress
                aria-label="Progress to next level"
                max={100}
                value={p.percent}
              />
              <small>
                {BigInt(p.remaining).toLocaleString('en-US')} XP to level{' '}
                {p.level + 1}
              </small>
            </div>
          )}
          <div className="hq-actions">
            <Link className="button primary" href="/collection">
              My collection →
            </Link>
            <a className="button" href="https://play.uglydex.com/#pfp">
              Play Ugly City
            </a>
            {c.isPublic && (
              <Link
                className="button"
                href={'/collector/' + c.slug + '?share=1'}
              >
                Share my profile ↗
              </Link>
            )}
            <Link className="button" href="/settings/appearance">
              Share collector card
            </Link>
          </div>
          {p && (
            <Link className="hq-profile" href="/me/achievements">
              {p.count} achievements unlocked ↗
            </Link>
          )}
          <Link
            className="hq-profile"
            href={c.isPublic ? '/collector/' + c.slug : '/me'}
          >
            View my profile ↗
          </Link>
        </div>
        <div className="hq-vault">
          <Link
            className="hq-card"
            href="/settings/appearance"
            aria-label={'Open ' + name + '’s collector card'}
          >
            <div className="thread-collector-card">
              <div>
                <CollectorCardFace
                  card={card}
                  artwork={avatar ? artworkUrl(avatar.tokenId, 384) : null}
                />
              </div>
            </div>
          </Link>
        </div>
      </section>
      {city && (
        <Wardrobe
          account={c.slug}
          access={[
            true,
            !!p?.count,
            !!d?.currentSets,
            (d?.discovered ?? 0) >= 100,
          ]}
        />
      )}
      <section className="hq-overview" aria-label="Collection overview">
        <div>
          <strong>{scoreFormat(held.owned)}</strong>
          <span>Currently held</span>
          <small>
            {[
              held.og !== null ? held.og + ' OG' : null,
              held.legendary !== null ? held.legendary + ' Legendary' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        {d ? (
          <>
            <div>
              <strong>{d.score.overall.toFixed(1)}%</strong>
              <span>Field Guide mastery</span>
              {c.isPublic && (
                <Suspense>
                  <Rank id={id} />
                </Suspense>
              )}
            </div>
            <div>
              <strong>
                {d.traits}
                <i> / {d.traitTotal}</i>
              </strong>
              <span>Traits discovered</span>
              <small>{d.score.trait.toFixed(1)}% of the catalog</small>
            </div>
            <div>
              <strong>
                {d.currentSets}
                <i> holding</i>
              </strong>
              <span>Completed sets</span>
              <small>{d.historicalSets} historical sets</small>
            </div>
          </>
        ) : (
          <div>
            <span>Field Guide updating</span>
            <Link href="/collection/dex">Open Field Guide →</Link>
          </div>
        )}
      </section>
    </>
  );
}

export async function Goals({ id }: { id: string }) {
  const [d, p] = await Promise.all([guide(id), progress(id)]);
  const goals = nextMilestones(d, p);
  return (
    <section>
      <Title href="/collection/sets" link="Explore sets">
        Your next milestones
      </Title>
      {goals.length ? (
        <div className="hq-goals">
          {goals.map((g) => (
            <Link key={g.label + g.name} href={g.href} className="hq-goal">
              {g.icon && (
                <Image unoptimized src={g.icon} width={48} height={48} alt="" />
              )}
              <div>
                <small>{g.label}</small>
                <h3>{g.name}</h3>
                <p>{g.detail}</p>
                <progress
                  aria-label={g.name}
                  value={g.progress}
                  max={g.required}
                />
                <b>
                  {scoreFormat(g.progress)} / {scoreFormat(g.required)}
                </b>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p>
          {d && p
            ? 'Browse the achievement and set catalogs for your completed goals.'
            : 'Your next goals appear once your Field Guide has been evaluated.'}
        </p>
      )}
    </section>
  );
}
export async function Favorites({ id }: { id: string }) {
  const ids = await favoriteTokenIds(id);
  const rows = ids.length
    ? await db().squig.findMany({
        where: { ...catalogScope, tokenId: { in: ids } },
        select: cardSelect,
      })
    : [];
  const cards = await cardsWithBadges(
    rows.sort((a, b) => ids.indexOf(a.tokenId) - ids.indexOf(b.tokenId)),
  );
  return (
    <section className="hq-favorites">
      <Title href="/collection" link="Manage favourites">
        Your favourite Squigs
      </Title>
      {cards.length ? (
        <CollectionGrid
          items={cards}
          controls={false}
          favorites={ids}
          editableFavorites
        />
      ) : (
        <div className="hq-invitation">
          <strong>Save a place for your favourites.</strong>
          <p>
            Tap the heart on up to six Squigs in your collection to display
            their cards here.
          </p>
          <Link href="/collection">Choose my Squigs →</Link>
        </div>
      )}
    </section>
  );
}
export async function Discover({ id }: { id: string }) {
  const d = await guide(id);
  if (!d) return null;
  const picks = await opportunities(id, d, await openSeaListings());
  if (!picks.length) return null;
  return (
    <section className="hq-discover">
      <Title href="/squigs/listings?sort=sets-desc" link="Browse listed Squigs">
        Collection opportunities
      </Title>
      <p className="hq-sub">
        What these OpenSea listings would add to your Field Guide.
      </p>
      <div className="hq-picks">
        {picks.map((t) => (
          <article key={t.tokenId}>
            <Link href={'/squig/' + t.tokenId} className="hq-specimen">
              <Artwork
                src={squigArtwork(t.tokenId)}
                alt={'Squig #' + t.tokenId}
                sizes="(max-width:600px) 34vw, 20vw"
              />
              <strong>Squig #{t.tokenId} ↗</strong>
            </Link>
            <div className="hq-findings">
              {t.missing.length > 0 && (
                <>
                  <h3>
                    {t.missing.length} new{' '}
                    {t.missing.length === 1 ? 'trait' : 'traits'}
                  </h3>
                  <p>{t.missing.map((v) => v.value).join(' · ')}</p>
                </>
              )}
              {t.advances > 0 && (
                <p>
                  Advances {t.advances} {t.advances === 1 ? 'set' : 'sets'}.
                </p>
              )}
              <a href={squigOpenSeaUrl(t.tokenId)}>View on OpenSea ↗</a>
              {t.finishes.map((s) => (
                <Link key={s.key} href={s.href}>
                  Completes {s.name} ↗
                </Link>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
export async function Journey({ id }: { id: string }) {
  const [d, p] = await Promise.all([guide(id), progress(id)]);
  const events = await journey(id, d, p);
  return (
    <section>
      <Title href="/me" link="Full history">
        Your collector journey
      </Title>
      {events.length ? (
        <ol className="hq-history">
          {events.map((e) => (
            <li key={e.at + e.href + e.name + e.detail}>
              <Link href={e.href}>
                {e.image && (
                  <Image
                    unoptimized
                    src={e.image}
                    alt=""
                    width={44}
                    height={44}
                  />
                )}
                <span>
                  <small>{e.name}</small>
                  <strong>{e.detail}</strong>
                </span>
                <time dateTime={e.at}>{date(e.at)}</time>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p>
          {!d || !p
            ? 'Checking your collector history…'
            : 'Your first recorded discovery or acquisition will appear here.'}
        </p>
      )}
    </section>
  );
}
export async function City() {
  const ranks = await standings();
  const podium =
    ranks?.rows.filter((r) => r.rank !== null && !r.pending).slice(0, 3) ?? [];
  const people = podium.length
    ? await db().collector.findMany({
        where: {
          id: { in: podium.map((r) => r.id) },
          isPublic: true,
          mergedIntoCollectorId: null,
        },
        select: { ...publicNameSelect, id: true },
      })
    : [];
  return (
    <aside className="hq-city">
      <Title href="/thread" link="Community thread">
        Ugly City
      </Title>
      {people.length > 0 && (
        <>
          <p>Top collectors by Field Guide mastery</p>
          <ol>
            {podium.map((r) => {
              const c = people.find((c) => c.id === r.id);
              return c ? (
                <li key={c.id}>
                  <span>#{r.rank}</span>
                  <Link href={'/collector/' + c.slug}>
                    {publicCollectorName(c)}
                  </Link>
                </li>
              ) : null;
            })}
          </ol>
        </>
      )}
      <Link href="/collectors">Full leaderboard →</Link>
    </aside>
  );
}
export function Headquarters({ id }: { id: string }) {
  return (
    <div
      role="region"
      className="collector-hq"
      aria-label="Collector headquarters"
    >
      <Suspense fallback={<Skeleton name="Collector identity" />}>
        <Hero id={id} />
      </Suspense>
      <Suspense fallback={<Skeleton name="Milestones" />}>
        <Goals id={id} />
      </Suspense>
      <Suspense fallback={<Skeleton name="Favourites" />}>
        <Favorites id={id} />
      </Suspense>
      <Suspense fallback={<Skeleton name="Opportunities" />}>
        <Discover id={id} />
      </Suspense>
      <div className="hq-lower">
        <Suspense fallback={<Skeleton name="Journey" />}>
          <Journey id={id} />
        </Suspense>
        <Suspense fallback={<Skeleton name="Community" />}>
          <City />
        </Suspense>
      </div>
    </div>
  );
}
