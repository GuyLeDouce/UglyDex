import '../arcade.css';
import './quiz.css';
import Link from 'next/link';
import { InsquigniationCredits } from '@/components/insquigniation-credits';
import {
  quizCreditsReserve,
  quizCreditsView,
  quizPracticeView,
} from '@/server/insquigniation-credits';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
export const dynamic = 'force-dynamic';
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await requireArcade();
  const { practice } = await searchParams;
  const credits = await quizCreditsView(access).catch(() => null);
  if ((credits || quizCreditsReserve() !== null) && practice !== '1') {
    return (
      <div className="arcade-world">
        <section className="arcade-hero">
          <p className="eyebrow">UGLY ARCADE</p>
          <h1>InSquigniation</h1>
          <div className="arcade-controls">
            <Link className="button" href="/arcade/insquigniation?practice=1">
              Practice
            </Link>
            <Link className="button" href="/arcade/wallet#charm-credits">
              Wallet
            </Link>
          </div>
        </section>
        {credits ? (
          <InsquigniationCredits initial={credits} />
        ) : (
          <p role="status">
            Real Credits are temporarily unavailable. Reload to check again, or
            choose Practice.
          </p>
        )}
      </div>
    );
  }
  const practiceView = await openPracticeWallet(access)
    .then(() => quizPracticeView(access))
    .catch(() => null);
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
          dignity in Practice.
        </p>
        {(credits || quizCreditsReserve() !== null) && (
          <Link className="button" href="/arcade/insquigniation">
            Real Credits
          </Link>
        )}
      </section>
      {practiceView ? (
        <InsquigniationCredits initial={practiceView} mode="practice" />
      ) : (
        <p role="status">
          Practice is temporarily unavailable. Reload to check again.
        </p>
      )}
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
