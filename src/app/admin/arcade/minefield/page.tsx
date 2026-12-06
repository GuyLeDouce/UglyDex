import '../../../arcade/arcade.css';
import '../../../arcade/malformed-minefield/minefield.css';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import {
  minefieldView,
  readMinefieldSettings,
} from '@/server/arcade-minefield';
import { ArcadeMinefieldSettings } from '@/components/arcade-minefield-settings';
import { MinefieldRecords } from '@/components/arcade-minefield';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function MinefieldAdmin() {
  const access = await requireArcade();
  const [settings, real, practice, issues] = await Promise.all([
    readMinefieldSettings(),
    minefieldView(access, 'real'),
    minefieldView(access, 'practice'),
    db().operationalAudit.findMany({
      where: {
        actor: 'collector:' + access.collectorId,
        action: 'ARCADE_MINEFIELD_ACTION_UNAVAILABLE',
        subject: 'minefield',
      },
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: { id: true, detail: true, createdAt: true },
    }),
  ]);
  return (
    <div className="arcade-world">
      <section className="page-heading">
        <h1>Malformed Minefield settings</h1>
        <p>
          Pause new rounds and review the owner’s activity. Open rounds can
          still settle while entries are paused.
        </p>
        <Link href="/arcade/malformed-minefield" className="button">
          Open Minefield
        </Link>
      </section>
      <ArcadeMinefieldSettings initial={settings} />
      <section className="panel">
        <h2>Outstanding rounds</h2>
        {[real, practice]
          .filter((item) => item.round?.status === 'ACTIVE')
          .map(
            ({ round }) =>
              round && (
                <p key={round.id}>
                  {round.mode === 'real' ? 'Real Credits' : 'Practice'} ·{' '}
                  {round.entry} Credits · {round.opened.length} safe digs ·{' '}
                  <code>{round.id}</code>
                </p>
              ),
          )}
        {real.round?.status !== 'ACTIVE' &&
          practice.round?.status !== 'ACTIVE' && <p>No active rounds.</p>}
      </section>
      <section className="panel">
        <h2>Unconfirmed actions</h2>
        {issues.length ? (
          <ul>
            {issues.map((issue) => {
              const data = issue.detail as {
                operation?: string;
                roundId?: string;
              };
              return (
                <li key={issue.id}>
                  {issue.createdAt.toISOString()} · {data.operation} ·{' '}
                  <code>{data.roundId}</code>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No unconfirmed actions recorded.</p>
        )}
      </section>
      <section className="minefield">
        <h2>Real Credits</h2>
        <MinefieldRecords view={real} />
      </section>
      <section className="minefield">
        <h2>Practice Credits</h2>
        <MinefieldRecords view={practice} />
      </section>
    </div>
  );
}
