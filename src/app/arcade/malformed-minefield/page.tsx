import '../arcade.css';
import './minefield.css';
import Link from 'next/link';
import { ArcadeMinefield } from '@/components/arcade-minefield';
import { requireArcade } from '@/server/arcade-page';
import { minefieldView } from '@/server/arcade-minefield';

export default async function MinefieldPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await requireArcade();
  const mode = (await searchParams).practice === '1' ? 'practice' : 'real';
  const view = await minefieldView(access, mode).catch(() => null);
  return (
    <div className="minefield arcade-world">
      <header className="mine-header">
        <div className="mine-header-title">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/arcade/minefield/mark.svg" width="58" height="58" alt="" />
          <div>
            <h1>Malformed Minefield</h1>
            <p>Dig deeper. Get uglier. Don’t get obliterated.</p>
          </div>
        </div>
        <nav aria-label="Minefield mode" className="mine-modes">
          <Link
            aria-current={mode === 'real' ? 'page' : undefined}
            className="button"
            href="/arcade/malformed-minefield"
            prefetch={false}
          >
            Real Credits
          </Link>
          <Link
            aria-current={mode === 'practice' ? 'page' : undefined}
            className="button"
            href="/arcade/malformed-minefield?practice=1"
            prefetch={false}
          >
            Practice
          </Link>
          <Link className="button" href="/arcade/wallet" prefetch={false}>
            Wallet
          </Link>
        </nav>
      </header>
      {view ? (
        <ArcadeMinefield key={mode} mode={mode} initial={view} />
      ) : (
        <p role="status">
          Minefield is temporarily unavailable. Reload to reconnect.
        </p>
      )}
    </div>
  );
}
