import './portal.css';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Artwork } from '@/components/artwork';
import { claimPortalActor, claimPortalQuote } from '@/server/claim-portal';
import { db } from '@/server/db';
import { ClaimAction } from './claim-action';
import { charmBalance } from '@/server/drip-sync';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: '$CHARM Claim Portal | UglyDex',
  robots: { index: false, follow: false },
};

const whole = new Intl.NumberFormat('en-CA');
const decimal = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export default async function ClaimPortalPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    sort?: string;
    historyBefore?: string;
  }>;
}) {
  const actor = await claimPortalActor();
  if (!actor) notFound();
  const params = await searchParams;
  const historyBefore =
    typeof params.historyBefore === 'string' &&
    /^\d{1,18}$/.test(params.historyBefore)
      ? params.historyBefore
      : undefined;
  const quote = await claimPortalQuote(historyBefore).catch(() => null);
  const pageSize = 12;
  const count = quote?.totalNfts ?? 0;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.max(
    1,
    Math.min(pages, Math.floor(Number(params.page)) || 1),
  );
  const sort =
    params.sort === 'units' || params.sort === 'age' ? params.sort : 'reward';
  const sorted = [...(quote?.nfts ?? [])].sort((a, b) => {
    if (sort === 'units') return b.unitValue - a.unitValue;
    if (sort === 'age') return b.elapsedMs - a.elapsedMs;
    return b.claimableAmount - a.claimableAmount;
  });
  const visible = sorted.slice((page - 1) * pageSize, page * pageSize);
  const chainIds: Record<string, number> = {
    ethereum: 1,
    base: 8453,
    polygon: 137,
    arbitrum: 42161,
    optimism: 10,
  };
  const coordinates = visible.flatMap((nft) => {
    const chainId = chainIds[nft.chain];
    const tokenId = Number(nft.tokenId);
    return chainId && tokenId <= 2147483647
      ? [
          {
            chainId,
            tokenId,
            contractAddress: {
              equals: nft.contractAddress,
              mode: 'insensitive' as const,
            },
          },
        ]
      : [];
  });
  const artwork = coordinates.length
    ? await db().squig.findMany({
        where: { OR: coordinates },
        select: {
          chainId: true,
          contractAddress: true,
          tokenId: true,
          imageUrl: true,
          name: true,
          rarityTier: true,
        },
      })
    : [];
  const byToken = new Map(
    artwork.map((asset) => [
      `${asset.chainId}:${asset.contractAddress.toLowerCase()}:${asset.tokenId}`,
      asset,
    ]),
  );
  const daily = quote?.dailyRate ?? 0;
  const live = process.env.CHARM_CLAIM_LIVE_ENABLED === '1';
  const balance = quote
    ? await charmBalance(actor.id, false).catch(() => null)
    : null;

  return (
    <div className="claim-portal">
      <section className="claim-chamber" aria-labelledby="claim-title">
        <div className="claim-console">
          <p className="claim-kicker">Ugly Labs · Collector rewards</p>
          <h1 id="claim-title">$CHARM Claim Portal</h1>
          <p>
            {actor.displayName || actor.discord.username || 'Collector'}, your
            Squigs have been busy.
          </p>
          <div className="claim-total">
            <span>Available to claim</span>
            <strong>{quote ? whole.format(quote.claimableAmount) : '—'}</strong>
            <span>$CHARM</span>
          </div>
          {quote ? (
            <p>
              {whole.format(count)} eligible NFTs · {decimal.format(daily)}{' '}
              $CHARM per day
            </p>
          ) : (
            <p role="status">
              {actor.discordTrackingConsent
                ? 'UglyBot rewards are temporarily unavailable.'
                : 'Enable Discord tracking in your profile to view your rewards.'}
            </p>
          )}
          {live && actor.discordTrackingConsent && (
            <ClaimAction
              confirmation={quote?.webClaimsEnabled ? quote.confirmation : null}
              amount={quote?.claimableAmount ?? 0}
              count={count}
              account={
                actor.discord.username ?? 'your verified Discord identity'
              }
            />
          )}
          <div className="claim-actions">
            {quote && !live && (
              <Link href="/claim" prefetch={false}>
                Refresh quote
              </Link>
            )}
            <Link
              href={
                actor.discordTrackingConsent ? '/charm' : '/settings/profile'
              }
              prefetch={false}
            >
              {actor.discordTrackingConsent
                ? 'View DRIP balance'
                : 'Open profile settings'}
            </Link>
          </div>
          <p className="claim-kicker">
            {quote
              ? `Updated ${date.format(new Date(quote.quotedAt))} UTC`
              : 'Reward quote unavailable'}
          </p>
          {balance?.balance != null && (
            <p>
              DRIP balance {decimal.format(Number(balance.balance))} $CHARM
              {balance.stale ? ' · update pending' : ''}
            </p>
          )}
          <p className="claim-kicker">
            {live
              ? 'Administrator access'
              : 'Admin preview · Collect through Discord'}
          </p>
        </div>
        <div className="claim-apparatus" aria-hidden="true">
          <div className="claim-lens">
            {actor.avatar ? (
              <Artwork src={actor.avatar} alt="" avatar sizes="168px" />
            ) : (
              <span>✦</span>
            )}
          </div>
        </div>
      </section>
      {quote && (
        <>
          <section className="claim-section" aria-labelledby="claim-collection">
            <div className="claim-section-heading">
              <div>
                <p className="claim-kicker">
                  {whole.format(quote.walletCount)} linked wallets
                </p>
                <h2 id="claim-collection">Your collection at work</h2>
              </div>
              {count > 0 && (
                <nav className="claim-actions" aria-label="Sort eligible NFTs">
                  <Link
                    href="/claim?sort=reward"
                    prefetch={false}
                    aria-current={sort === 'reward' ? 'true' : undefined}
                  >
                    Highest rewards
                  </Link>
                  <Link
                    href="/claim?sort=units"
                    prefetch={false}
                    aria-current={sort === 'units' ? 'true' : undefined}
                  >
                    Earning units
                  </Link>
                  <Link
                    href="/claim?sort=age"
                    prefetch={false}
                    aria-current={sort === 'age' ? 'true' : undefined}
                  >
                    Longest accruing
                  </Link>
                </nav>
              )}
            </div>
            {quote.partialScoring && (
              <p role="status">
                UglyBot could not score every NFT in this quote.
              </p>
            )}
            {!quote.walletCount ? (
              <p>
                Use Connect Wallet in Discord Holder Verification to link your
                holdings.
              </p>
            ) : (
              !count && <p>No eligible NFTs are contributing to this quote.</p>
            )}
            <div className="claim-specimens">
              {visible.map((nft) => {
                const asset = byToken.get(
                  `${chainIds[nft.chain]}:${nft.contractAddress}:${nft.tokenId}`,
                );
                const name =
                  asset?.name || `${nft.collectionName} #${nft.tokenId}`;
                return (
                  <article
                    key={`${nft.chain}:${nft.contractAddress}:${nft.tokenId}`}
                  >
                    <Artwork
                      src={asset?.imageUrl ?? null}
                      alt={name}
                      sizes="(max-width: 555px) 45vw, 220px"
                    />
                    <div>
                      <h3>{name}</h3>
                      <small>
                        {nft.collectionName} · #{nft.tokenId}
                      </small>
                      <p>
                        {decimal.format(nft.claimableAmount)} $CHARM accrued
                      </p>
                      <small>
                        {decimal.format(nft.unitValue)}{' '}
                        {quote.payoutType === 'per_up'
                          ? quote.pointsLabel
                          : 'eligible NFT'}
                        {asset?.rarityTier ? ` · ${asset.rarityTier}` : ''}
                      </small>
                      <small>
                        {decimal.format(nft.elapsedMs / 86_400_000)} days
                        accruing
                      </small>
                      {nft.lastClaimedAt && (
                        <small>
                          Last claim {date.format(new Date(nft.lastClaimedAt))}{' '}
                          UTC
                        </small>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            {pages > 1 && (
              <nav
                className="claim-actions claim-pages"
                aria-label="Eligible NFT pages"
              >
                {page > 1 && (
                  <Link
                    href={`/claim?sort=${sort}&page=${page - 1}#claim-collection`}
                    prefetch={false}
                  >
                    Previous
                  </Link>
                )}
                <span>
                  {page} of {pages}
                </span>
                {page < pages && (
                  <Link
                    href={`/claim?sort=${sort}&page=${page + 1}#claim-collection`}
                    prefetch={false}
                  >
                    Next
                  </Link>
                )}
              </nav>
            )}
          </section>
          {quote.collections.length > 0 && (
            <section className="claim-section" aria-labelledby="claim-earnings">
              <h2 id="claim-earnings">Earning breakdown</h2>
              <ul className="claim-history">
                {quote.collections.map((collection) => (
                  <li key={collection.key}>
                    <strong>{collection.name}</strong>
                    <span>{whole.format(collection.count)} NFTs</span>
                    <span>
                      {decimal.format(collection.dailyRate)} $CHARM per day
                    </span>
                    <span>
                      {decimal.format(collection.accrued)} $CHARM accrued before
                      aggregate rounding
                    </span>
                  </li>
                ))}
              </ul>
              <dl className="claim-facts">
                <div>
                  <dt>Estimated 7-day earnings</dt>
                  <dd>{decimal.format(daily * 7)} $CHARM</dd>
                </div>
                <div>
                  <dt>Estimated 30-day earnings</dt>
                  <dd>{decimal.format(daily * 30)} $CHARM</dd>
                </div>
              </dl>
              <p>
                Estimates assume your current eligible holdings and reward rates
                stay the same.
              </p>
            </section>
          )}
          <details className="claim-section">
            <summary>Show calculation</summary>
            <p>
              Each eligible NFT earns over its own accrual period. UglyBot
              totals those rewards and rounds down once for the claim.
            </p>
            <dl className="claim-facts">
              <div>
                <dt>Earning units</dt>
                <dd>
                  {decimal.format(quote.totalUnits)}{' '}
                  {quote.payoutType === 'per_up'
                    ? quote.pointsLabel
                    : 'eligible NFTs'}
                </dd>
              </div>
              <div>
                <dt>Daily rate per unit</dt>
                <dd>{decimal.format(quote.payoutAmount)} $CHARM</dd>
              </div>
              <div>
                <dt>Rounded base reward</dt>
                <dd>{whole.format(quote.baseAmount)} $CHARM</dd>
              </div>
              <div>
                <dt>Verification adjustment</dt>
                <dd>{whole.format(quote.unverifiedPenaltyAmount)} $CHARM</dd>
              </div>
              <div>
                <dt>Final claimable reward</dt>
                <dd>{whole.format(quote.claimableAmount)} $CHARM</dd>
              </div>
            </dl>
            <p>Unclaimed rewards follow the NFT when it changes owners.</p>
          </details>
          <section className="claim-section" aria-labelledby="claim-history">
            <h2 id="claim-history">Claim history</h2>
            {quote.history.length ? (
              <ul className="claim-history">
                {quote.history.map((event) => (
                  <li key={event.id}>
                    <span>
                      <strong>
                        {decimal.format(Number(event.amount))} $CHARM
                      </strong>{' '}
                      · {event.nftCount} NFTs
                    </span>
                    {event.source && (
                      <span>
                        {event.source === 'discord'
                          ? 'Claimed via Discord'
                          : 'Claimed via UglyDex'}
                      </span>
                    )}
                    <time dateTime={event.date}>
                      {date.format(new Date(event.date))} UTC
                    </time>
                    {event.receipt && (
                      <a href={event.receipt}>Discord receipt</a>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No recorded claims yet.</p>
            )}
            <nav className="claim-actions" aria-label="Claim history pages">
              {historyBefore && (
                <Link href="/claim#claim-history" prefetch={false}>
                  Newest claims
                </Link>
              )}
              {quote.hasOlderHistory && (
                <Link
                  href={`/claim?historyBefore=${quote.history.at(-1)?.id}#claim-history`}
                  prefetch={false}
                >
                  Older claims
                </Link>
              )}
            </nav>
          </section>
          <details className="claim-section">
            <summary>How it works</summary>
            <p>
              Your eligible NFTs earn $CHARM over time. When you collect,
              UglyBot updates the same NFT records for Discord and UglyDex and
              deposits the reward into your existing DRIP account.
            </p>
            <p>
              If a specimen changes hands before a claim, its unclaimed rewards
              go with it.
            </p>
          </details>
        </>
      )}
    </div>
  );
}
