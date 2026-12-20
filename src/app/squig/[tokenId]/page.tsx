import { CollectorCardLink } from '@/components/collector-card-link';
import { collectorCardTokenIds } from '@/server/collector-card';
import { StatusIconStrip } from '@/components/status-icon-strip';
import { personalIconSummaries } from '@/server/status-icons';
import { squigHistoryIcons } from '@/server/activity';
import { SetIconStrip } from '@/components/set-icon-strip';
import { matchingSetIcons } from '@/domain/set-icons';
import { collectionSets } from '@/domain/dex-catalog';
import { ShareControls } from '@/components/share-controls';
import { absoluteUrl, shareMetadata } from '@/server/sharing';
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tokenId: string }>;
}) {
  return shareMetadata({ kind: 'squig', entity: (await params).tokenId });
}
import { ActivityView, EcosystemSummary } from '@/components/activity';
import Link from 'next/link';
import { Progression } from '@/components/progression';
import { notFound } from 'next/navigation';
import { squigProfile } from '@/server/profiles';
import { Artwork } from '@/components/artwork';
import { SquigCityCard } from '@/components/squig-city-card';
import { TradingCardFace } from '@/components/trading-card-face';
import { Passport } from '@/components/passport';
import { passport } from '@/server/provenance';
import {
  publicCustoms,
  displayCustom,
  ownedSquig,
} from '@/server/collectibles';
import { currentSession } from '@/server/auth';
import { DisplayArt } from '@/components/display-art';
import { SquigMarket } from '@/components/opensea';
export default async function Squig({
  params,
  searchParams,
}: {
  params: Promise<{ tokenId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const r = await squigProfile((await params).tokenId);
  if (r.status === 'invalid') notFound();
  if (r.status !== 'ready')
    return (
      <section className="empty-state">
        <h1>Squig #{r.tokenId}</h1>
        <p>
          {r.status === 'empty'
            ? 'This Squig has not been indexed yet.'
            : 'The index is temporarily unavailable.'}
        </p>
        <Link href="/squigs">Back to the field guide →</Link>
      </section>
    );
  const s = r.squig;
  const history = await passport(r.squigId, await searchParams);
  const customs = await publicCustoms(s.tokenId),
    session = await currentSession();
  const [personalIcons, recordedIcons] = await Promise.all([
    personalIconSummaries(session?.collectorId, [s.tokenId]),
    squigHistoryIcons(r.squigId),
  ]);
  const statusIcons = [
    ...(personalIcons.get(s.tokenId) ?? []),
    ...recordedIcons,
    {
      key: 'provenance',
      name: 'Provenance',
      description: 'Explore indexed ownership and transfer history.',
      href: '#passport',
    },
    ...(customs.length
      ? [
          {
            key: 'custom-artwork',
            name: 'Custom artwork',
            description: 'Verified custom artwork is available for this Squig.',
            href: '#customs',
          },
        ]
      : []),
  ];
  const owned = session
    ? await ownedSquig(session.collectorId, s.tokenId)
    : null;
  const collectorCard =
    (await collectorCardTokenIds(session?.collectorId, [s.tokenId])).length > 0;
  const preferred =
    session && owned
      ? await displayCustom(session.collectorId, s.tokenId)
      : null;
  return (
    <>
      <div className="squig-detail-top">
        <ShareControls
          spec={{ kind: 'squig', entity: String(s.tokenId) }}
          url={absoluteUrl('/squig/' + s.tokenId)}
          copy={'Squig #' + s.tokenId + ' has a story.'}
          label="Share image ↗"
        />
        <Link
          className="button share-passport-link"
          href={'/share?kind=passport&entity=' + s.tokenId}
        >
          Share Passport ↗
        </Link>
        <Link
          className="button"
          href={
            '/share?kind=passport&entity=' +
            s.tokenId +
            '&format=trading-card#interactive-card'
          }
        >
          View Interactive Card
        </Link>
        {collectorCard && <CollectorCardLink tokenId={s.tokenId} />}
        <div className="breadcrumb">
          <Link href="/squigs">Field guide</Link>
          <span>/ Squig #{s.tokenId}</span>
        </div>
      </div>
      <section className="specimen">
        <SquigCityCard
          key={s.tokenId}
          token={s.tokenId}
          og={!!s.og}
          owned={!!owned && !r.digested}
          traits={s.traits.map((t): [string, string] => [
            t.traitType.trim(),
            t.value.trim(),
          ])}
        >
          <div className="squig-spin passport-spin">
            <div className="squig-spin-rotor">
              <TradingCardFace item={s} priority heading={false} />
            </div>
          </div>
        </SquigCityCard>
        <div className="specimen-info">
          <p className="eyebrow">SQUIGS RELOADED / ETHEREUM</p>
          <h1>
            Squig <span>#{s.tokenId}</span>
          </h1>
          <div className="tags">
            <span>{s.rarity ?? 'Unclassified'}</span>
            {s.og && <span>OG</span>}
            {s.legendary && <span className="legendary">Legendary</span>}
          </div>
          {r.relationship && <p className="relationship">● {r.relationship}</p>}
          <div className="specimen-stats">
            <div>
              <strong>{s.uglyPoints?.toLocaleString() ?? '—'}</strong>
              <span>UglyPoints</span>
            </div>
            <div>
              <strong>{s.mawRank ?? '—'}</strong>
              <span>Maw Rank</span>
            </div>
            <div>
              <strong>{r.transferCount}</strong>
              <span>Indexed transfers</span>
            </div>
            {history.summary?.complete && (
              <div>
                <strong>{history.summary.uniqueWallets}</strong>
                <span>Unique holder wallets</span>
              </div>
            )}
          </div>
          <p>
            One of 4,444 creatures from another world, come to observe and
            imitate humans.
          </p>
          <nav className="anchor-nav" aria-label="Squig sections">
            <a href="#achievements">Achievements & badges</a>
            <a href="#ecosystem">Duels & activity</a>
            <a href="#traits">Traits</a>
            <a href="#points">UglyPoints</a>
            <a href="#ownership">Ownership</a>
            <a href="#passport">Transactions & holders</a>
          </nav>
          <div className="specimen-sets">
            <p className="eyebrow">Status & history</p>
            <StatusIconStrip icons={statusIcons} limit={8} />
          </div>
          <div className="specimen-sets">
            <p className="eyebrow">Potential collector sets</p>
            <SetIconStrip
              sets={matchingSetIcons(
                {
                  tokenId: s.tokenId,
                  og: s.og ?? false,
                  legendary: s.legendary ?? false,
                  rarityTier: s.rarity ?? '',
                  traits: Object.fromEntries(
                    s.traits.map((t) => [t.traitType, t.value]),
                  ),
                },
                collectionSets,
              )}
            />
          </div>
          <SquigMarket tokenId={s.tokenId} />
        </div>
      </section>
      <Progression
        subject="SQUIG"
        id={r.squigId}
        path={`/squig/${s.tokenId}/achievements`}
        public
      />
      <section id="traits" className="section-heading">
        <p className="eyebrow">THE ANATOMY OF UGLY</p>
        <h2>Every little detail.</h2>
        <div className="trait-grid">
          {s.traits
            .filter(
              (t) => t.value.trim() && t.value.trim().toLowerCase() !== 'none',
            )
            .map((t) => (
              <Link
                className="trait"
                key={t.traitType}
                href={`/squigs?trait=${encodeURIComponent(t.traitType)}&value=${encodeURIComponent(t.value)}`}
              >
                <small>{t.traitType}</small>
                <strong>{t.value}</strong>
                <span aria-hidden>↗</span>
              </Link>
            ))}
        </div>
      </section>
      <div className="profile-grid">
        <section id="points" className="panel">
          <h2>UglyPoints</h2>
          <p className="big-number">
            {s.uglyPoints?.toLocaleString() ?? 'Unavailable'}
          </p>
          <p>
            This Squig’s collection power. Maw Rank follows the ecosystem’s
            shared rarity rules.
          </p>
          <small>
            Rarity class: {s.rarity ?? 'Not indexed'} · No financial valuation.
          </small>
        </section>
        <section id="ownership" className="panel">
          <h2>{r.digested ? 'Digested · preserved forever' : 'Ownership'}</h2>
          {r.digested && (
            <p>
              The Maw records a verified digestion. This Squig’s artwork and
              history remain part of UglyDex.
            </p>
          )}
          {r.holdingWallet ? (
            <div>
              <p className="wallet-line">
                <small>Holding wallet</small>
                <br />
                {r.holdingWallet}
              </p>
              {r.owner && (
                <Link className="text-link" href={`/collector/${r.owner.slug}`}>
                  {r.owner.displayName || r.owner.slug} ↗
                </Link>
              )}
            </div>
          ) : !r.digested ? (
            <p>Current ownership has not been indexed.</p>
          ) : null}
          {r.acquiredAt && (
            <small>
              Owned since{' '}
              {r.acquiredAt.toLocaleDateString('en-US', {
                timeZone: 'UTC',
              })}
            </small>
          )}
          {r.holdingWallet && !r.acquiredAt && (
            <p>Acquisition transaction not indexed yet.</p>
          )}
          <p>{r.transferCount} indexed transfers</p>
          <small>
            Indexed observations may cover only part of this Squig’s lifetime.
          </small>
        </section>
      </div>
      {customs.length > 0 && (
        <section id="customs" className="gallery-room">
          <p className="eyebrow">SAME SQUIG. ANOTHER SIDE.</p>
          <h2>Official Customs</h2>
          <p>
            Verified alternate representations. Original metadata, traits,
            UglyPoints and NFT ownership are unchanged.
          </p>
          {owned && (
            <DisplayArt
              tokenId={s.tokenId}
              customs={customs}
              selected={preferred?.key ?? null}
            />
          )}
          <div className="exhibition exhibition-grid">
            {customs.map((c) => (
              <figure key={c.key}>
                <Artwork
                  src={c.image}
                  alt={c.name + ' · Official Custom of Squig #' + s.tokenId}
                />
                <figcaption>
                  <h3>{c.name}</h3>
                  <span className="badge">Official Custom</span>
                  <p>{c.description}</p>
                  <p>
                    {c.artist && 'Art by ' + c.artist}{' '}
                    {c.issuedAt?.slice(0, 10)}
                  </p>
                  <ShareControls
                    spec={{
                      kind: 'custom',
                      entity: String(s.tokenId),
                      key: c.key,
                    }}
                    url={absoluteUrl(
                      '/share?kind=custom&entity=' +
                        s.tokenId +
                        '&key=' +
                        c.key,
                    )}
                    copy={c.name + ' — Official Custom of Squig #' + s.tokenId}
                  />
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <EcosystemSummary
        squigId={r.squigId}
        public
        path={`/squig/${s.tokenId}#ecosystem`}
      />
      <ActivityView
        squigId={r.squigId}
        public
        path={`/squig/${s.tokenId}`}
        params={await searchParams}
      />
      <Passport data={history} tokenId={s.tokenId} />
    </>
  );
}
