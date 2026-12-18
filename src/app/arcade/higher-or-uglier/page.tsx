import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import '../arcade.css';
import './higher.css';
import Link from 'next/link';
import { ArcadeCreditReading } from '@/components/arcade-runtime';
import type { Metadata } from 'next';
import { ArcadeHigher, GuestHigher } from '@/components/arcade-higher';
import { arcadePlayer } from '@/server/arcade-page';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
import {
  guestCards,
  higherView,
  readHigherSettings,
} from '@/server/arcade-higher';

export const metadata: Metadata = { title: 'Higher or Uglier — UglyDex' };

export default async function HigherPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string; mode?: string }>;
}) {
  const access = await arcadePlayer();
  if (!access) {
    const config = await readHigherSettings().catch(() => null);
    return (
      <div
        className="higher arcade-world arcade-machine-room"
        data-machine="specimen"
      >
        <header className="higher-header">
          <div>
            <h1>Higher or Uglier</h1>
          </div>
        </header>
        {config?.enabled && config.practice ? (
          <GuestHigher cards={guestCards()} settings={config} />
        ) : (
          <p role="status">Practice is temporarily unavailable.</p>
        )}
      </div>
    );
  }
  const [query, settings] = await Promise.all([
    searchParams,
    readHigherSettings().catch(() => null),
  ]);
  const mode =
    !arcadeCanUseRealCredits(access) ||
    query.practice === '1' ||
    query.mode === 'practice'
      ? 'practice'
      : 'real';
  if (mode === 'practice')
    await openPracticeWallet(access).catch(() => undefined);
  const view = settings
    ? await higherView(access, mode).catch(() => null)
    : null;
  return (
    <div
      className="higher arcade-world arcade-machine-room"
      data-machine="specimen"
    >
      <header className="higher-header">
        <div>
          <h1>
            Higher <small>or</small> Uglier
          </h1>
          <p>Think you know ugly? Prove it.</p>
        </div>
        <nav className="arcade-controls" aria-label="Credit mode">
          <Link
            href="/arcade/higher-or-uglier?practice=1"
            className="button"
            aria-current={mode === 'practice' ? 'page' : undefined}
          >
            Practice
          </Link>
          {arcadeCanUseRealCredits(access) && (
            <Link
              href="/arcade/higher-or-uglier"
              className="button"
              aria-current={mode === 'real' ? 'page' : undefined}
            >
              Real Credits
            </Link>
          )}
          <Link href="/arcade/wallet" className="button">
            Cashier
          </Link>
        </nav>
      </header>
      {view ? (
        <ArcadeHigher mode={mode} initial={view} key={mode} />
      ) : (
        <>
          <ArcadeCreditReading mode={mode} balance={null} />
          <p role="status">
            The cabinet is temporarily unavailable. Reload to reconnect.
          </p>
        </>
      )}
    </div>
  );
}
