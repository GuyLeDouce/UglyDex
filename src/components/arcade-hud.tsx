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
  guest = false,
  practiceOnly = false,
}: {
  children: ReactNode;
  initial: Reading;
  guest?: boolean;
  practiceOnly?: boolean;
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
            <span>
              {guest ? 'Guest' : mode === 'real' ? 'Real Credits' : 'Practice'}
            </span>
            <strong>
              {guest && balance === null
                ? 'Free play'
                : balance === null
                  ? '—'
                  : number.format(balance)}
            </strong>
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
            {!guest && (
              <>
                <Link
                  href="/arcade/wallet"
                  prefetch={false}
                  aria-current={path === '/arcade/wallet' ? 'page' : undefined}
                >
                  {practiceOnly ? 'Practice wallet' : 'Cashier'}
                </Link>
                <Link
                  href="/arcade/records"
                  prefetch={false}
                  aria-current={path === '/arcade/records' ? 'page' : undefined}
                >
                  Records
                </Link>
              </>
            )}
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
            {!guest && <ArcadeSoundMenu />}
            <Link href="/">
              UglyDex <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </nav>
        {practiceOnly && path === '/arcade' && (
          <div className="guest-invite">
            <div>
              <p>
                Discord connected. Your Practice scores count toward the weekly
                leaderboards.
              </p>
              <Link href="/">Link your Squig wallet →</Link>
            </div>
          </div>
        )}
        {guest && (
          <details
            key={path}
            className="guest-invite"
            open={path === '/arcade' || path === '/arcade/leaderboards'}
          >
            <summary>
              Guest scores aren’t saved · <b>Join &amp; log in</b>
            </summary>
            <div>
              <p>
                <a
                  href="https://squigs.io/discord"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Join the Squigs Discord
                </a>{' '}
                and claim free $CHARM there. Need help? Tag{' '}
                <strong>@guyledouce</strong>.
              </p>
              <p>
                Log in to UglyDex with Discord before you play to save scores
                and compete on the weekly Practice leaderboards. No wallet
                needed.
              </p>
              <form action="/api/auth/discord" method="post">
                <input type="hidden" name="destination" value="arcade" />
                <button type="submit">Log in with Discord</button>
              </form>
            </div>
          </details>
        )}
        <div className="arcade-interior">{children}</div>
      </div>
    </Counter.Provider>
  );
}
