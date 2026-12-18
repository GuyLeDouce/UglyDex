import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import '../arcade.css';
import './portal-hunt.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArcadeCreditReading } from '@/components/arcade-runtime';
import { ArcadeMinefield, GuestHunt } from '@/components/arcade-minefield';
import { arcadePlayer } from '@/server/arcade-page';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
import {
  guestPool,
  readMinefieldSettings,
  minefieldView,
} from '@/server/arcade-minefield';

export const metadata: Metadata = { title: 'Squig Portal Hunt — UglyDex' };

export default async function SquigPortalHuntPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await arcadePlayer();
  if (!access) {
    const config = await readMinefieldSettings().catch(() => null);
    return (
      <div
        className="minefield arcade-world arcade-machine-room"
        data-machine="portal"
      >
        <header className="mine-header">
          <div>
            <h1>Squig Portal Hunt</h1>
          </div>
        </header>
        {config?.enabled && config.practice ? (
          <GuestHunt pool={guestPool()} settings={config} />
        ) : (
          <p role="status">Practice is temporarily unavailable.</p>
        )}
      </div>
    );
  }
  const mode =
    !arcadeCanUseRealCredits(access) || (await searchParams).practice === '1'
      ? 'practice'
      : 'real';
  if (mode === 'practice')
    await openPracticeWallet(access).catch(() => undefined);
  const view = await minefieldView(access, mode).catch(() => null);
  return (
    <div
      className="minefield arcade-world arcade-machine-room"
      data-machine="portal"
    >
      <header className="mine-header">
        <div className="mine-header-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/arcade/minefield/mark.svg" width="58" height="58" alt="" />
          <div>
            <h1>Squig Portal Hunt</h1>
            <p>Find the Squigs. Get out before the Mysterious One finds you.</p>
          </div>
        </div>
        <nav aria-label="Portal Hunt mode" className="mine-modes">
          {arcadeCanUseRealCredits(access) && (
            <Link
              aria-current={mode === 'real' ? 'page' : undefined}
              className="button"
              href="/arcade/squig-portal-hunt"
              prefetch={false}
            >
              Real Credits
            </Link>
          )}
          <Link
            aria-current={mode === 'practice' ? 'page' : undefined}
            className="button"
            href="/arcade/squig-portal-hunt?practice=1"
            prefetch={false}
          >
            Practice
          </Link>
          <Link className="button" href="/arcade/wallet" prefetch={false}>
            Cashier
          </Link>
        </nav>
      </header>
      {view ? (
        <ArcadeMinefield key={mode} mode={mode} initial={view} />
      ) : (
        <>
          <ArcadeCreditReading mode={mode} balance={null} />
          <p role="status">
            Portal Hunt is temporarily unavailable. Reload to reconnect.
          </p>
        </>
      )}
    </div>
  );
}
