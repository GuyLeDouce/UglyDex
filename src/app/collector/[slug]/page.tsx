import { profileImage } from '@/domain/sharing';
import { profileChoices } from '@/domain/profile-challenge';
import { ProfileChallenge } from '@/components/profile-challenge';
import Link from 'next/link';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { collectorProfile } from '@/server/profiles';
import { currentSession } from '@/server/auth';
import { appearance } from '@/server/cosmetics';
import { appearanceClass } from '@/domain/cosmetics';
import { GALLERIES_ENABLED } from '@/domain/features';
import { absoluteUrl, collectorCardPresentation } from '@/server/sharing';
import { publicGuide, publicProgress } from '@/server/public-exhibition';
import { avatarSquigId } from '@/server/collector-avatar';
import { firstSquigHeldAt } from '@/server/headquarters';
import { headquartersStandings } from '@/server/community';
import { artworkUrl } from '@/domain/artwork-delivery';
import { formatAmount } from '@/domain/activity';
import { ownedEditions } from '@/server/editions';
import { EditionGrid } from '@/components/editions';
import { CollectorCardFace } from '@/components/collector-card-face';
import { Carousel } from '@/components/collector-home/carousel';
import { Showcase } from '@/components/collector-home/motion';
import '@/components/headquarters.css';
import '@/components/collector-home/preview.css';
import { CollectorThread } from '@/components/collector-thread';
import {
  TrophyCase,
  GalleryShowcase,
  CollectorHighlights,
  CollectorActivityPreview,
} from '@/components/showcase';
import { ProfileShare } from '@/components/profile-share';
import { ShareControls } from '@/components/share-controls';
import type { SearchParams } from '@/components/catalog';
import { publicCollectorMetadata } from './metadata';

export const dynamic = 'force-dynamic';
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return publicCollectorMetadata((await params).slug);
}
const displayDate = (at: Date | string) =>
  new Date(at).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

async function Rank({ id }: { id: string }) {
  // Ranking is optional while the leaderboard is being evaluated.
  const standings = await headquartersStandings().catch(() => null);
  const row = standings?.rows.find((r) => r.id === id);
  return row?.rank && !row.pending ? (
    <Link href="/collectors">#{row.rank} in collector mastery</Link>
  ) : null;
}
async function Editions({ id }: { id: string }) {
  const editions = await ownedEditions(id, true);
  return editions.length ? (
    <section>
      <h2>Customs · {editions.length} owned</h2>
      <EditionGrid items={editions} />
    </section>
  ) : null;
}
export default async function Collector({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const r = await collectorProfile((await params).slug);
  if (r.status === 'missing') notFound();
  if (r.status !== 'ready')
    return (
      <section className="empty-state">
        <h1>Profile temporarily unavailable.</h1>
        <p>Please try again shortly.</p>
      </section>
    );
  const p = r.profile,
    id = r.collectorId,
    base = '/collector/' + p.slug;
  const full = r.collectionVisibility === 'FULL';
  const [style, guide, progress, session, since, query] = await Promise.all([
    appearance(id),
    publicGuide(id),
    publicProgress(id),
    currentSession(),
    full && p.wallets.length && !p.unclaimed ? firstSquigHeldAt(id) : null,
    searchParams,
  ]);
  const d = guide?.status === 'ready' ? guide : null,
    xp = progress?.status === 'ready' ? progress : null;
  const tokenId = avatarSquigId(p.avatar);
  const avatar = tokenId && p.avatar ? { tokenId, url: p.avatar } : null;
  const name = p.displayName || 'Collector';
  const card = collectorCardPresentation(
    { slug: p.slug, isPublic: true },
    name,
    avatar,
    guide,
    progress,
  );
  const favorites = r.featured.map((card) => card.tokenId);
  const highlights = [
    ...r.featured,
    ...(full
      ? r.summary.top.filter((card) => !favorites.includes(card.tokenId))
      : []),
  ].slice(0, 6);
  const owner = session?.collectorId === id;
  const choices = p.unclaimed ? [] : profileChoices(highlights);
  const mixed = favorites.length > 0 && highlights.length > favorites.length;
  const page =
    typeof query.threadPage === 'string' && /^\d{1,4}$/.test(query.threadPage)
      ? Math.max(1, Number(query.threadPage))
      : 1;
  const events = [
    ...(xp?.recent ?? []).flatMap((a) =>
      a.at
        ? [
            {
              at: a.at,
              title: a.name,
              label: 'Achievement earned',
              href: base + '/achievements',
            },
          ]
        : [],
    ),
    ...(xp?.milestones ?? []).map((m) => ({
      at: m.at,
      title: 'Level ' + m.level,
      label: 'Progression',
      href: base + '/achievements',
    })),
    ...(d?.cards ?? []).flatMap((s) =>
      s.revealed && s.firstCompletedAt
        ? [
            {
              at: s.firstCompletedAt,
              title: s.name,
              label: 'First set completion',
              href: base + '/sets',
            },
          ]
        : [],
    ),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 4);
  if (since)
    events.push({
      at: since.toISOString(),
      title: 'First recorded Squig',
      label: 'Collection began',
      href: base + '/collection',
    });
  events.sort(
    (a, b) => b.at.localeCompare(a.at) || a.title.localeCompare(b.title),
  );
  return (
    <Showcase className={appearanceClass(style) + ' public-exhibition'}>
      <section className="ex-hero hq-hero" aria-label="Collector identity">
        <div className="ex-identity hq-intro">
          <p className="eyebrow">
            {p.unclaimed
              ? 'UNCLAIMED HOLDER'
              : 'SQUIGS RELOADED · COLLECTOR PROFILE'}
          </p>
          <h1>{name}</h1>
          <div className="ex-distinction">
            {xp?.title && <strong>{xp.title}</strong>}
            <Suspense>
              <Rank id={id} />
            </Suspense>
          </div>
          {since && (
            <p>
              Collector since{' '}
              <time dateTime={since.toISOString()}>{displayDate(since)}</time>
            </p>
          )}
          {p.bio && <p className="bio">{p.bio}</p>}
          <div className="ex-actions">
            <a className="ex-play" href="https://play.uglydex.com/#pfp">
              Play Ugly City
            </a>
            <ProfileShare
              name={name}
              url={absoluteUrl(base)}
              poster={profileImage(p.slug, !!p.unclaimed)}
              owner={owner}
              initialOpen={owner && query.share === '1'}
              challenge={choices.length > 0}
            />
            {choices.length > 0 && (
              <a className="ex-play" href="#challenge">
                Pick the ugliest ↓
              </a>
            )}
            {owner && <Link href="/settings/profile">Edit my profile</Link>}
          </div>
          {(p.wallets.length > 0 ||
            p.discord.length > 0 ||
            r.charm?.balance != null) && (
            <details className="ex-identities">
              <summary>Public collector details</summary>
              {p.wallets.map((w) => (
                <p className="wallet-line" key={w}>
                  {w}
                </p>
              ))}
              {p.discord.map((n) => (
                <p key={n}>Discord · {n}</p>
              ))}
              {r.charm?.balance != null && (
                <p>
                  {formatAmount(r.charm.balance)} $CHARM ·{' '}
                  {r.charm.stale ? 'last known balance' : 'updated'}{' '}
                  {r.charm.updatedAt?.slice(0, 10)}
                </p>
              )}
            </details>
          )}
        </div>
        <figure className="ex-card hq-vault">
          <Link
            className="hq-card"
            href={card.path + '#interactive-card'}
            aria-label={'Inspect ' + name + '’s Collector Card'}
          >
            <div className="thread-collector-card">
              <div>
                <CollectorCardFace
                  card={card}
                  artwork={avatar ? artworkUrl(avatar.tokenId, 384) : null}
                />
              </div>
            </div>
            <span>Inspect Collector Card ↗</span>
          </Link>
        </figure>
      </section>
      <section
        className="ex-holdings hq-overview"
        aria-label="Current collection"
      >
        <div>
          <strong>{r.summary.owned.toLocaleString('en-US')}</strong>
          <span>Squigs currently held</span>
        </div>
        {full && !!r.summary.og && (
          <div>
            <strong>{r.summary.og}</strong>
            <span>OG Squigs</span>
          </div>
        )}
        {full && !!r.summary.legendary && (
          <div>
            <strong>{r.summary.legendary}</strong>
            <span>Legendary Squigs</span>
          </div>
        )}
        {d && !p.unclaimed && (
          <div>
            <strong>{d.score.overall.toFixed(1)}%</strong>
            <span>Field Guide mastery</span>
          </div>
        )}
        {xp && (
          <div>
            <strong>Level {xp.level}</strong>
            <span>{BigInt(xp.xp).toLocaleString('en-US')} XP</span>
          </div>
        )}
      </section>
      {choices.length > 0 && (
        <ProfileChallenge
          key={
            p.slug + JSON.stringify(choices.map((c) => [c.tokenId, c.points]))
          }
          choices={choices}
          name={name}
          url={absoluteUrl(base)}
        />
      )}
      {!session && (
        <aside className="ex-invite ex-enter">
          <p className="eyebrow">NEW TO SQUIGS?</p>
          <h2>Get a little ugly.</h2>
          <p>
            Play free in the Arcade. Join Discord for free $CHARM and sign in to
            save your scores. Already own a Squig? Claim your profile and show
            it off.
          </p>
          <div>
            <Link href="/arcade" className="button primary">
              Play free →
            </Link>
            <a
              href="https://squigs.io/discord"
              target="_blank"
              rel="noopener noreferrer"
            >
              Join Discord ↗
            </a>
            <Link href="/squigs/listings">Find a Squig</Link>
            <Link href="/connect">Claim my profile</Link>
          </div>
        </aside>
      )}
      {!p.unclaimed && <TrophyCase id={id} slug={p.slug} />}
      {highlights.length > 0 && (
        <section className="ex-favourites">
          <div className="ex-section-title">
            <div>
              <p className="eyebrow">
                {mixed
                  ? 'PERSONALLY SELECTED FAVOURITES + OTHER HOLDINGS'
                  : r.featured.length
                    ? 'PERSONALLY SELECTED'
                    : 'AUTOMATIC SELECTION · CURRENT HOLDINGS'}
              </p>
              <h2>
                {r.featured.length && !mixed
                  ? 'Favourite Squigs'
                  : 'Collection highlights'}
              </h2>
            </div>
            {owner && <Link href="/collection">Choose favourites →</Link>}
            {full && (
              <Link href={base + '/collection'}>
                Explore the full collection →
              </Link>
            )}
          </div>
          <Carousel key={p.slug} cards={highlights} favorites={favorites} />
        </section>
      )}
      <CollectorHighlights id={id} slug={p.slug} />
      {events.length > 0 && (
        <section className="ex-journey">
          <div className="ex-section-title">
            <h2>Collector journey</h2>
            <Link href={base + '/activity'}>Explore activity →</Link>
          </div>
          <ol>
            {events.map((e) => (
              <li key={e.label + e.title + e.at}>
                <time dateTime={e.at}>{displayDate(e.at)}</time>
                <div>
                  <small>{e.label}</small>
                  <Link href={e.href}>{e.title}</Link>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {r.chainHistory.length > 0 && (
        <details>
          <summary>Verified blockchain history</summary>
          <p>Indexed holding periods for the public wallet.</p>
          <ul>
            {r.chainHistory.map((h, i) => (
              <li key={i}>
                <Link href={'/squig/' + h.tokenId}>Squig #{h.tokenId}</Link> ·{' '}
                {displayDate(h.acquiredAt)} →{' '}
                {h.lostAt ? displayDate(h.lostAt) : 'Currently held'}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Suspense>
        {full && <Editions id={id} />}
        {GALLERIES_ENABLED && <GalleryShowcase id={id} slug={p.slug} />}
      </Suspense>
      <details className="ex-archive" open={!!query.threadPage}>
        <summary>Community thread &amp; ecosystem activity</summary>
        <Suspense fallback={<p role="status">Loading public activity…</p>}>
          <CollectorActivityPreview id={id} slug={p.slug} />
          <CollectorThread collectorSlug={p.slug} page={page} />
        </Suspense>
      </details>
      <div className="ex-studio">
        <ShareControls
          spec={{ kind: 'collector', entity: p.slug, template: style.share }}
          url={absoluteUrl(base)}
          copy={name + '’s Squigs collection on UglyDex.'}
        />
      </div>
    </Showcase>
  );
}
