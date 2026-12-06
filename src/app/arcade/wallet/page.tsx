import '../arcade.css';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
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
    dripBalanceView(access.collectorId),
    practiceWalletView(access).catch(() => null),
    mawExchangeView(access).catch(() => null),
  ]);
  return (
    <div className="arcade-world arcade-wallet-world">
      <section className="arcade-hero">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>Wallet</h1>
        <p>
          Manage your CHARM-backed credits and your separate practice balance.
        </p>
      </section>
      {exchange && (
        <>
          <ArcadeMawExchange initial={exchange} />
          <Link
            className="button"
            href="/arcade/enter-the-maw"
            prefetch={false}
          >
            Return to Enter the Maw
          </Link>
        </>
      )}
      <ArcadeLiveCharm initial={drip} />
      <ArcadePracticeWallet initial={practice} />
    </div>
  );
}
