import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { InsquigniationPractice } from '@/components/insquigniation-practice';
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
    <div className="arcade-world">
      <section className="arcade-hero">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>InSquigniation</h1>
        <p>
          Enter InSquignito’s office. Survive the questions and keep your
          dignity. Practice only, using your existing UglyDex sign-in.
        </p>
      </section>
      <InsquigniationPractice available={arcadeConfigured()} />
      {!d ? (
        <section className="panel" role="status">
          <h2>Historical game records unavailable</h2>
          <p>
            The Arcade service is not connected, so nothing is shown. No data is
            cached.
          </p>
        </section>
      ) : (
        <section className="panel">
          <h2>Original game records</h2>
          <p className="arcade-muted">
            Read-only historical results, separate from this practice interview.
          </p>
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
    </div>
  );
}
