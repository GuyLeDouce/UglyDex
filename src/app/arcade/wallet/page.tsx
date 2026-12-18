import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import Link from 'next/link';
import '../arcade.css';
import Image from 'next/image';
import { requireArcade } from '@/server/arcade-page';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
import { dripBalanceView } from '@/server/arcade-wallet';
import { ArcadeMawExchange } from '@/components/arcade-maw-exchange';
import { mawExchangeView } from '@/server/arcade-maw-exchange';
import { ArcadeLiveCharm } from '@/components/arcade-live-charm';
import { ArcadePracticeWallet } from '@/components/arcade-practice-wallet';
import { practiceWalletView } from '@/server/arcade-practice-ledger';
import { cashierSetupIssue } from '@/server/arcade-maw-pilot';

const setupMessages = {
  discord: 'Sign in with the Discord account you use for Squigs and DRIP.',
  consent:
    'Enable Discord tracking in your wallet settings so UglyDex can verify your DRIP account.',
  drip: 'We couldn’t verify a DRIP account for your connected Discord. Check that you use the same Discord account in Squigs and DRIP, then try again.',
  wallet:
    'We couldn’t match your existing Arcade wallet to the verified DRIP account. Contact Ugly Labs support for help.',
  service:
    'The cashier is temporarily unavailable while UglyDex verifies its connection to DRIP.',
};
export const dynamic = 'force-dynamic';
export default async function Page() {
  const access = await requireArcade();
  const [drip, practice, exchange] = await Promise.all([
    access.practiceId ? null : dripBalanceView(access.collectorId),
    openPracticeWallet(access)
      .then(() => practiceWalletView(access))
      .catch(() => null),
    mawExchangeView(access).catch(() => null),
  ]);
  const setupIssue =
    !exchange &&
    !access.discordOnly &&
    (!access.practiceId || process.env.ARCADE_REAL_HOLDERS_ENABLED === '1')
      ? await cashierSetupIssue(access).catch(() => 'service' as const)
      : null;
  return (
    <div
      className="arcade-world arcade-wallet-world arcade-station"
      data-machine="cashier"
    >
      <section className="arcade-station-sign">
        <div>
          <p className="arcade-kicker">Ugly Labs credit exchange</p>
          <h1>Arcade cashier</h1>
          <p>
            {arcadeCanUseRealCredits(access)
              ? 'Buy Real Credits with $CHARM or cash out to DRIP.'
              : access.discordOnly
                ? 'Your Practice credits are shared across all four games. Real Credits require a verified Squig holding.'
                : 'Set up Real Credits or check your Practice balance.'}
          </p>
        </div>
        <Image
          src="/arcade/lobby/cashier.svg"
          width={240}
          height={150}
          alt=""
        />
      </section>
      {access.discordOnly && (
        <Link className="button" href="/">
          Link your wallet on UglyDex →
        </Link>
      )}
      {exchange && <ArcadeMawExchange initial={exchange} />}
      {setupIssue && (
        <section className="panel">
          <h2>Real Credits setup</h2>
          <p>{setupMessages[setupIssue]}</p>
          {setupIssue === 'discord' && (
            <form method="post" action="/api/auth/discord">
              <button className="button" type="submit">
                Continue with Discord
              </button>
            </form>
          )}
          {['discord', 'consent', 'drip'].includes(setupIssue) && (
            <Link href="/settings/wallets">Manage connections</Link>
          )}
        </section>
      )}
      {drip && !exchange && <ArcadeLiveCharm initial={drip} />}
      <ArcadePracticeWallet initial={practice} showCounter={!exchange} />
    </div>
  );
}
