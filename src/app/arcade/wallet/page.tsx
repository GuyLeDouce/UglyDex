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
            {!arcadeCanUseRealCredits(access)
              ? 'Check your Practice balance and review recent activity.'
              : 'Exchange $CHARM and Real Credits, check your Practice balance, and review recent activity.'}
          </p>
        </div>
        <Image
          src="/arcade/lobby/cashier.svg"
          width={240}
          height={150}
          alt=""
        />
      </section>
      {exchange && <ArcadeMawExchange initial={exchange} />}
      {!exchange &&
        access.practiceId &&
        process.env.ARCADE_REAL_HOLDERS_ENABLED === '1' && (
          <section className="panel">
            <h2>Connect your Arcade wallet</h2>
            <p>
              Real Credits use your verified Discord account and linked DRIP
              balance.
            </p>
            {!access.discordId && (
              <form method="post" action="/api/auth/discord">
                <button className="button" type="submit">
                  Continue with Discord
                </button>
              </form>
            )}
            <Link href="/settings/wallets">Manage connections</Link>
          </section>
        )}
      {drip && <ArcadeLiveCharm initial={drip} />}
      <ArcadePracticeWallet initial={practice} showCounter={!exchange} />
    </div>
  );
}
