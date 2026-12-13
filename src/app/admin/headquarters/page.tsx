import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { currentSession } from '@/server/auth';
import { db } from '@/server/db';
import {
  cardSelect,
  cardsWithBadges,
  catalogScope,
} from '@/server/collections';
import { Carousel } from '@/components/collector-home/carousel';
import { Showcase } from '@/components/collector-home/motion';
import {
  CollectorHome,
  Gallery,
  Explore,
  Disconnected,
} from '@/components/collector-home';
import {
  canonicalTokens,
  collectionSets,
  traitCatalog,
} from '@/domain/dex-catalog';
import { completion, evaluateSet, tokenTraits } from '@/domain/dex';
import { artworkUrl } from '@/domain/artwork-delivery';
import { CollectorCardFace } from '@/components/collector-card-face';
import { collectorCardPresentation } from '@/server/sharing';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Collector home preview | UglyDex',
  robots: { index: false, follow: false },
};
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
        <Explore simulation />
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
    <CollectorHome id={id}>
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
    </CollectorHome>
  );
}
