import { arcadeWithdrawalAccess } from '@/server/arcade-bridge';
import { onboardingState } from '@/server/onboarding';
import { OnboardingChoice } from '@/components/onboarding-choice';
import Link from 'next/link';
import { requireCollector } from '@/server/session';
import { db } from '@/server/db';
import { CharmDripLink } from '@/components/charm-drip-link';
import { Connect } from '@/components/connect';
import { WalletActions } from '@/components/wallet-actions';
export default async function Wallets() {
  const id = await requireCollector(),
    wallets = await db().collectorWallet.findMany({
      where: { collectorId: id },
      orderBy: [{ isPrimary: 'desc' }, { firstSeenAt: 'asc' }],
    });
  const [discord, drip] = await Promise.all([
    db().externalIdentity.count({
      where: {
        collectorId: id,
        provider: 'DISCORD',
        authenticatedAt: { not: null },
      },
    }),
    db().dripIdentity.count({ where: { collectorId: id } }),
  ]);
  const [setup, arcadeWithdrawal] = await Promise.all([
    onboardingState(id),
    arcadeWithdrawalAccess().catch(() => null),
  ]);
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">MANY WALLETS. ONE COLLECTOR.</p>
        <h1>Connected wallets.</h1>
        <p>
          Active, verified Ethereum wallets contribute to your collection.
          Revoking a wallet preserves its historical discoveries.
        </p>
        <Link href="/settings/profile">Profile & privacy settings →</Link>
      </section>
      <div className="wallet-list">
        {wallets.map((w) => (
          <section className="panel" key={w.id}>
            <div className="inline">
              <h2>{w.isPrimary ? 'Primary wallet' : 'Linked wallet'}</h2>
              <span className="badge">{w.status}</span>
            </div>
            <p className="wallet-line">
              {w.checksumAddress || w.walletAddress}
            </p>
            <p>
              {w.source} · Ethereum · Verified{' '}
              {w.verifiedAt.toLocaleDateString('en-US', { timeZone: 'UTC' })}
            </p>
            <small>
              Linked{' '}
              {w.firstSeenAt.toLocaleDateString('en-US', { timeZone: 'UTC' })} ·{' '}
              {w.status === 'ACTIVE'
                ? 'Contributes to current collection'
                : 'Historical evidence only'}
            </small>
            {w.status === 'ACTIVE' && (
              <WalletActions id={w.id} isPrimary={w.isPrimary} />
            )}
          </section>
        ))}
      </div>
      <section className="panel">
        <h2>Account connections</h2>
        {arcadeWithdrawal && (
          <Link href="/settings/arcade-credits">Withdraw Arcade credits</Link>
        )}
        <p>
          Discord: {discord ? 'Connected' : 'Not connected'} · DRIP:{' '}
          {drip ? 'Connected' : 'Not connected'}
        </p>
        <p>
          Discord and DRIP identifiers are private. Discord authorization is
          independent of UglyBot verification.
        </p>
      </section>
      <section className="panel">
        <h2>Discord activity tracking</h2>
        <p>
          {setup.discordTrackingConsent === true ? 'Enabled' : 'Opted out'}.
          This controls community activity imports. Public on-chain history is
          separate. Changing tracking does not remove an authorized sign-in
          method.
        </p>
        {setup.discordTrackingConsent === true ? (
          <OnboardingChoice action="decline">
            Opt out of Discord activity tracking
          </OnboardingChoice>
        ) : setup.discordVerified ? (
          <OnboardingChoice action="enable">
            Enable Discord activity tracking
          </OnboardingChoice>
        ) : (
          <form method="post" action="/api/auth/discord">
            <input type="hidden" name="trackingConsent" value="yes" />
            <button className="button">
              Authorize Discord and enable tracking
            </button>
          </form>
        )}
      </section>
      {setup.discordTrackingConsent === true && setup.discordVerified && (
        <CharmDripLink />
      )}
      <section className="panel">
        <h2>Link another identity</h2>
        <p>
          Select a different account in your wallet, then sign a new
          verification message. If wallet sharing is enabled in Profile &
          privacy, each linked wallet will be publicly associated with your
          collector profile. Disable wallet sharing before linking if you want
          that association kept private.
        </p>
        <Connect showDiscord={false} />
      </section>
    </>
  );
}
