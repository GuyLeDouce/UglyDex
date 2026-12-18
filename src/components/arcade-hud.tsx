'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Counter, type Reading } from './arcade-runtime';
import { ArcadeSoundMenu } from './arcade-sound-menu';

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });

export function ArcadeShell({
  children,
  initial,
}: {
  children: ReactNode;
  initial: Reading;
}) {
  const [reading, setReading] = useState<Reading | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const path = usePathname();
  const query = useSearchParams();
  const practiceRequested =
    query.get('practice') === '1' ||
    (path === '/arcade/higher-or-uglier' && query.get('mode') === 'practice');
  const { mode, balance } =
    practiceRequested && reading?.mode !== 'practice'
      ? { mode: 'practice', balance: null }
      : (reading ?? initial);
  return (
    <Counter.Provider value={setReading}>
      <div className="ugly-arcade">
        <nav className="arcade-concourse" aria-label="Ugly Arcade">
          <Link
            href="/arcade"
            prefetch={false}
            className="arcade-sign"
            aria-current={path === '/arcade' ? 'page' : undefined}
          >
            <span aria-hidden="true">✦</span> Arcade floor
          </Link>
          <div
            className="arcade-credit-counter"
            data-mode={mode}
            aria-live="polite"
            aria-atomic="true"
          >
            <span>{mode === 'real' ? 'Real Credits' : 'Practice'}</span>
            <strong>{balance === null ? '—' : number.format(balance)}</strong>
          </div>
          <button
            type="button"
            className="game-menu"
            aria-expanded={menuOpen}
            aria-controls="arcade-links"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
          <div
            id="arcade-links"
            className="arcade-concourse-links"
            onClick={(event) => {
              if ((event.target as Element).closest('a')) setMenuOpen(false);
            }}
          >
            <Link
              href="/arcade/wallet"
              prefetch={false}
              aria-current={path === '/arcade/wallet' ? 'page' : undefined}
            >
              Cashier
            </Link>
            <Link
              href="/arcade/records"
              prefetch={false}
              aria-current={path === '/arcade/records' ? 'page' : undefined}
            >
              Records
            </Link>
            <Link
              href={
                '/arcade/leaderboards' +
                (mode === 'practice' ? '?practice=1' : '')
              }
              prefetch={false}
              aria-current={
                path === '/arcade/leaderboards' ? 'page' : undefined
              }
            >
              Leaderboards
            </Link>
            <Link
              href="/arcade/help"
              prefetch={false}
              aria-current={path === '/arcade/help' ? 'page' : undefined}
            >
              Help
            </Link>
            <ArcadeSoundMenu />
            <Link href="/">
              UglyDex <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </nav>
        <div className="arcade-interior">{children}</div>
      </div>
    </Counter.Provider>
  );
}
