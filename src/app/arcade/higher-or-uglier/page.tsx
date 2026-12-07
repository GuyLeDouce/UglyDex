import '../arcade.css';
import './higher.css';
import Link from 'next/link';
import type { Metadata } from 'next';
import { ArcadeHigher } from '@/components/arcade-higher';
import { requireArcade } from '@/server/arcade-page';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
import { higherView, readHigherSettings } from '@/server/arcade-higher';

export const metadata: Metadata = { title: 'Higher or Uglier — UglyDex' };

export default async function HigherPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string; mode?: string }>;
}) {
  const access = await requireArcade();
  const [query, settings] = await Promise.all([
    searchParams,
    readHigherSettings().catch(() => null),
  ]);
  const mode =
    query.practice === '1' || query.mode === 'practice' ? 'practice' : 'real';
  if (mode === 'practice')
    await openPracticeWallet(access).catch(() => undefined);
  const view = settings
    ? await higherView(access, mode).catch(() => null)
    : null;
  return (
    <main className="higher arcade-world">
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
          <Link
            href="/arcade/higher-or-uglier"
            className="button"
            aria-current={mode === 'real' ? 'page' : undefined}
          >
            Real Credits
          </Link>
          <Link href="/arcade/wallet" className="button">
            Wallet
          </Link>
        </nav>
      </header>
      {view ? (
        <ArcadeHigher mode={mode} initial={view} key={mode} />
      ) : (
        <p role="status">
          The cabinet is temporarily unavailable. Reload to reconnect.
        </p>
      )}
    </main>
  );
}
