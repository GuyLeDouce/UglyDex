import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
export const dynamic = 'force-dynamic';
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
export default async function Page() {
  const access = await requireArcade();
  const r = arcadeConfigured()
    ? await callArcade(access, 'insquigniationSummary')
    : null;
  const d =
    r?.ok && r.data && typeof r.data === 'object'
      ? (r.data as Record<string, unknown>)
      : null;
  const rows: [string, number | null][] = d
    ? [
        ['Runs played', num(d.runs)],
        ['Best score', num(d.bestScore)],
        ['Leaderboard rank', num(d.rank)],
      ]
    : [];
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>InSquigniation</h1>
        <p>
          Your existing game results, read from the Arcade service. The
          standalone game, rewards and leaderboard are unchanged.
        </p>
      </section>
      {!d ? (
        <section className="panel" role="status">
          <h2>Unavailable</h2>
          <p>
            The Arcade service is not connected, so nothing is shown. No data is
            cached.
          </p>
        </section>
      ) : (
        <section className="panel">
          <dl>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v ?? 'No record'}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}
