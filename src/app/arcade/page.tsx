import './arcade.css';
import Image from 'next/image';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
export const dynamic = 'force-dynamic';
export default async function ArcadePage() {
  const access = await requireArcade();
  const status = arcadeConfigured() ? await callArcade(access, 'status') : null;
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">ADMIN PREVIEW</p>
        <h1>Ugly Arcade</h1>
        <p>
          Squigs games inside UglyDex, using your existing sign-in. Service
          status: {status?.ok ? 'connected' : 'unavailable'}.
        </p>
      </section>
      <div className="arcade-grid">
        <section className="panel">
          <Image
            unoptimized
            src="/arcade/city.webp"
            alt=""
            width={320}
            height={180}
          />
          <h2>InSquigniation</h2>
          <p>Your summary from the existing game. Read-only.</p>
          <Link className="button primary" href="/arcade/insquigniation">
            Open
          </Link>
        </section>
        <section className="panel">
          <Image
            unoptimized
            src="/arcade/maw.webp"
            alt=""
            width={320}
            height={180}
          />
          <h2>Enter the Maw</h2>
          <p>Practice only. Credits have no value and cannot be redeemed.</p>
          <Link className="button primary" href="/arcade/enter-the-maw">
            Practice
          </Link>
        </section>
        <section className="panel">
          <h2>Wallet</h2>
          <p>
            Read-only $CHARM and isolated practice wallet. Exchange is disabled.
          </p>
          <Link className="button" href="/arcade/wallet">
            View
          </Link>
        </section>
      </div>
    </>
  );
}
