import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { dripBalanceView } from '@/server/arcade-wallet';
import { ArcadeLiveCharm } from '@/components/arcade-live-charm';
import { ArcadePracticeWallet } from '@/components/arcade-practice-wallet';
import { practiceWalletView } from '@/server/arcade-practice-ledger';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const access = await requireArcade();
  const [drip, practice] = await Promise.all([
    dripBalanceView(access.collectorId),
    practiceWalletView(access).catch(() => null),
  ]);
  return (
    <div className="arcade-world arcade-wallet-world">
      <section className="arcade-hero">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>Wallet</h1>
        <p>
          Real CHARM is read-only. Practice credits are a completely separate
          test balance.
        </p>
      </section>
      <ArcadeLiveCharm initial={drip} />
      <ArcadePracticeWallet initial={practice} />
      <p className="arcade-muted">
        CHARM exchange, prizes and cash-out are disabled.
      </p>
    </div>
  );
}
