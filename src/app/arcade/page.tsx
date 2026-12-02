import './arcade.css';
import Image from 'next/image';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { practiceWalletView } from '@/server/arcade-practice-ledger';
export const dynamic = 'force-dynamic';

export default async function ArcadePage() {
  const access = await requireArcade();
  const [status, wallet] = await Promise.all([
    arcadeConfigured() ? callArcade(access, 'status') : null,
    practiceWalletView(access).catch(() => null),
  ]);
  return (
    <div className="arcade-world">
      <section className="arcade-hero">
        <p className="eyebrow">UGLY CITY / ADMIN PREVIEW</p>
        <h1>Ugly Arcade</h1>
        <p>Welcome to the strange side of UglyDex.</p>
        <span className="arcade-tag">
          {status?.ok ? 'Service connected' : 'Service unavailable'}
        </span>
      </section>
      <div className="arcade-world-grid">
        <section className="arcade-world-card">
          <Image
            unoptimized
            src="/arcade/city.webp"
            alt=""
            width={640}
            height={360}
          />
          <div className="arcade-card-copy">
            <p className="eyebrow">THE INTERVIEW</p>
            <h2>InSquigniation</h2>
            <p>Your existing game summary, read-only.</p>
            <Link className="button" href="/arcade/insquigniation">
              Open
            </Link>
          </div>
        </section>
        <section className="arcade-world-card">
          <Image
            unoptimized
            src="/arcade/maw.webp"
            alt=""
            width={640}
            height={360}
          />
          <div className="arcade-card-copy">
            <p className="eyebrow">THE MAW MACHINE</p>
            <h2>Enter the Maw</h2>
            <p>Non-redeemable practice. Portals, cascades and a hungry Maw.</p>
            <Link className="button" href="/arcade/enter-the-maw">
              Practice
            </Link>
          </div>
        </section>
        <section className="arcade-world-card arcade-lobby-wallet">
          <div className="arcade-card-copy">
            <p className="eyebrow">YOUR PRACTICE WALLET</p>
            <h2 className="arcade-wallet-balance">
              {wallet
                ? wallet.state.balance.toLocaleString('en-US')
                : 'Unavailable'}
            </h2>
            <p>Non-redeemable credits. CHARM is read-only.</p>
            <p>
              {wallet
                ? (wallet.state.archive?.length ?? 0) +
                  ' / 5 portraits recovered'
                : 'Archive unavailable'}
            </p>
            <Link className="button" href="/arcade/wallet">
              Open wallet
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
