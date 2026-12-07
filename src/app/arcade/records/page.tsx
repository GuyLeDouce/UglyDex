import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import Link from 'next/link';
import { ArcadeCreditReading } from '@/components/arcade-runtime';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { higherView } from '@/server/arcade-higher';
import { minefieldView } from '@/server/arcade-minefield';
import { persistentPracticeEnabled } from '@/server/arcade-practice-bank';
import { practiceWalletView } from '@/server/arcade-practice-ledger';
import { mawPilotView } from '@/server/arcade-maw-pilot';
import { mawExchangeView } from '@/server/arcade-maw-exchange';

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 });

export default async function ArcadeRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await requireArcade();
  const mode =
    !arcadeCanUseRealCredits(access) || (await searchParams).practice === '1'
      ? 'practice'
      : 'real';
  const [higher, hunt, legacy, realWallet, practiceWallet, exchange] =
    await Promise.all([
      higherView(access, mode).catch(() => null),
      minefieldView(access, mode).catch(() => null),
      !access.practiceId && arcadeConfigured()
        ? callArcade(access, 'insquigniationSummary')
        : null,
      mode === 'real' ? mawPilotView(access).catch(() => null) : null,
      mode === 'practice' && persistentPracticeEnabled()
        ? practiceWalletView(access).catch(() => null)
        : null,
      mode === 'real' ? mawExchangeView(access).catch(() => null) : null,
    ]);
  const original =
    legacy?.ok && typeof legacy.data === 'object' && legacy.data !== null
      ? (legacy.data as Record<string, unknown>)
      : null;
  const modeQuery = mode === 'practice' ? '?practice=1' : '';
  const recentMaw = exchange?.activity.filter((item) =>
    item.id.startsWith('maw-'),
  );
  const terminals = [
    {
      title: 'Enter the Maw',
      rows: practiceWallet
        ? ([
            ['Spins', practiceWallet.statistics.spins],
            ['Bonus purchases', practiceWallet.statistics.purchases],
            ['Biggest recorded win', practiceWallet.statistics.best[0]?.award],
          ] as const)
        : recentMaw
          ? ([
              ['Recent spins', recentMaw.length],
              [
                'Biggest recent win',
                recentMaw.length
                  ? Math.max(...recentMaw.map((item) => item.creditUnits)) / 100
                  : undefined,
              ],
            ] as const)
          : null,
      href: '/arcade/enter-the-maw' + modeQuery,
    },
    {
      title: 'Squig Portal Hunt',
      rows: hunt?.available
        ? ([
            ['Hunts played', hunt.stats.played],
            ['Most Squigs found', hunt.stats.mostSafe],
            ['Best multiplier', hunt.stats.bestMultiplier],
          ] as const)
        : null,
      href: '/arcade/squig-portal-hunt' + modeQuery + '#hunt-records',
    },
    {
      title: 'Higher or Uglier',
      rows:
        higher && (mode === 'real' ? realWallet : practiceWallet)
          ? ([
              ['Rounds played', higher.stats.rounds],
              ['Longest streak', higher.stats.streak],
              ['Best multiplier', higher.stats.multiplier],
            ] as const)
          : null,
      href: '/arcade/higher-or-uglier' + modeQuery + '#specimen-records',
    },
    {
      title: 'InSquigniation · Original game',
      rows: original
        ? ([
            ['Runs played', original.runs],
            ['Best score', original.bestScore],
            ['Leaderboard rank', original.rank],
          ] as const)
        : null,
      href: '/arcade/insquigniation' + modeQuery,
    },
  ];

  return (
    <div className="arcade-world arcade-station" data-machine="records">
      <ArcadeCreditReading
        mode={mode}
        balance={
          mode === 'practice'
            ? (practiceWallet?.state.balance ?? null)
            : realWallet
              ? realWallet.balanceUnits / 100
              : null
        }
      />
      <section className="arcade-station-sign">
        <div>
          <p className="arcade-kicker">Ugly Labs archives</p>
          <h1>Record room</h1>
          <p>Personal scores, streaks and credit activity.</p>
        </div>
      </section>
      <nav className="arcade-controls" aria-label="Records mode">
        {arcadeCanUseRealCredits(access) && (
          <Link
            className="button"
            href="/arcade/records"
            aria-current={mode === 'real' ? 'page' : undefined}
          >
            Real Credits
          </Link>
        )}
        <Link
          className="button"
          href="/arcade/records?practice=1"
          aria-current={mode === 'practice' ? 'page' : undefined}
        >
          Practice
        </Link>
      </nav>
      {terminals
        .filter(
          ({ title }) =>
            !access.practiceId || title !== 'InSquigniation · Original game',
        )
        .map(({ title, rows, href }) => (
          <section className="arcade-records-terminal" key={title}>
            <h2>{title}</h2>
            {rows ? (
              <dl>
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {typeof value === 'number' && Number.isFinite(value)
                        ? number.format(value) +
                          (label === 'Best multiplier' ? '×' : '')
                        : '—'}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p>Records are currently unavailable.</p>
            )}
            <Link href={href}>Visit cabinet</Link>
          </section>
        ))}
      <section className="arcade-records-terminal">
        <h2>Credit activity</h2>
        <p>See recent wagers, payouts and wallet exchanges at the cashier.</p>
        <Link href="/arcade/wallet#credit-activity">View recent activity</Link>
      </section>
    </div>
  );
}
