import '../../../arcade/arcade.css';
import '../../../arcade/higher-or-uglier/higher.css';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import {
  higherCatalogSummary,
  higherView,
  readHigherSettings,
} from '@/server/arcade-higher';
import { ArcadeHigherSettings } from '@/components/arcade-higher-settings';
import { HigherRecords } from '@/components/arcade-higher';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function HigherAdmin() {
  const access = await requireArcade();
  const [settings, practice, real, failures] = await Promise.all([
    readHigherSettings(),
    higherView(access, 'practice'),
    higherView(access, 'real'),
    db().operationalAudit.findMany({
      where: {
        actor: 'collector:' + access.collectorId,
        action: 'ARCADE_HIGHER_ACTION_UNAVAILABLE',
      },
      select: { createdAt: true, detail: true },
      orderBy: { createdAt: 'desc' },
      take: 12,
    }),
  ]);
  const catalog = higherCatalogSummary();
  return (
    <main className="higher arcade-world">
      <Link href="/admin/arcade">Arcade administration</Link>
      <h1>Higher or Uglier settings</h1>
      <ArcadeHigherSettings settings={settings} />
      <details className="higher-panel">
        <summary>Deck and opening payouts</summary>
        <p>
          {catalog.count} eligible · {catalog.excluded} excluded
        </p>
        <p>
          Source revision <code>{catalog.source}</code>
        </p>
        <p>
          Deck fingerprint <code>{catalog.version}</code>
        </p>
        <p>
          Example gross payouts for the smallest configured entry after a
          successful first prediction, before ledger rounding and the payout
          cap.
        </p>
        <div
          className="arcade-history"
          role="region"
          tabIndex={0}
          aria-label="Ugly Points distribution"
        >
          <table>
            <thead>
              <tr>
                <th>Ugly Points</th>
                <th>Cards</th>
                <th>Higher count</th>
                <th>Lower count</th>
                <th>Higher quote</th>
                <th>Lower quote</th>
              </tr>
            </thead>
            <tbody>
              {catalog.distribution.map(({ points, count, lower, higher }) => {
                const gross = (n: number) =>
                  lower && higher && n
                    ? (
                        (((Math.min(...settings.entries) * settings.targetBps) /
                          10_000) *
                          (lower + higher)) /
                        n
                      ).toFixed(3)
                    : '—';
                return (
                  <tr key={points}>
                    <th scope="row">{points}</th>
                    <td>{count}</td>
                    <td>{higher}</td>
                    <td>{lower}</td>
                    <td>{gross(higher)}</td>
                    <td>{gross(lower)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      {(
        [
          ['Practice', practice],
          ['Real Credits', real],
        ] as const
      ).map(([name, view]) => (
        <section className="higher-panel" key={name}>
          <h2>{name}</h2>
          {view.round?.status === 'ACTIVE' && (
            <p>
              Active round <code>{view.round.id}</code> · entry{' '}
              {view.round.entry} · streak {view.round.correct} · collectible{' '}
              {view.round.gross}
            </p>
          )}
          <HigherRecords view={view} />
        </section>
      ))}
      <details className="higher-panel">
        <summary>Recent unconfirmed actions</summary>
        {failures.length ? (
          <ul>
            {failures.map((event, index) => (
              <li key={index}>
                {event.createdAt.toISOString()}{' '}
                <code>{JSON.stringify(event.detail)}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p>No unconfirmed actions.</p>
        )}
      </details>
    </main>
  );
}
