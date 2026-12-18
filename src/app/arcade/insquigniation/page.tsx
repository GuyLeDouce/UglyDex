import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import '../arcade.css';
import './quiz.css';
import Link from 'next/link';
import {
  InsquigniationCredits,
  GuestQuiz,
} from '@/components/insquigniation-credits';
import {
  quizCreditsReserve,
  quizCreditsView,
  quizPracticeView,
} from '@/server/insquigniation-credits';
import { arcadePlayer } from '@/server/arcade-page';
import { ArcadeCreditReading } from '@/components/arcade-runtime';
import { openPracticeWallet } from '@/server/arcade-practice-bank';
export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ practice?: string }>;
}) {
  const access = await arcadePlayer();
  if (!access)
    return (
      <div
        className="arcade-world arcade-machine-room"
        data-machine="broadcast"
      >
        <section className="arcade-hero">
          <h1>InSquigniation</h1>
        </section>
        <GuestQuiz />
      </div>
    );
  const { practice } = await searchParams;
  const credits = !arcadeCanUseRealCredits(access)
    ? null
    : await quizCreditsView(access).catch(() => null);
  const showReal =
    arcadeCanUseRealCredits(access) &&
    (credits || quizCreditsReserve() !== null);
  if (showReal && practice !== '1') {
    return (
      <div
        className="arcade-world arcade-machine-room"
        data-machine="broadcast"
      >
        <section className="arcade-hero">
          <div>
            <p className="arcade-kicker">Ugly Labs Television</p>
            <h1>InSquigniation</h1>
          </div>
          <nav className="arcade-controls" aria-label="InSquigniation mode">
            <Link
              className="button"
              href="/arcade/insquigniation"
              aria-current="page"
            >
              Real Credits
            </Link>
            <Link className="button" href="/arcade/insquigniation?practice=1">
              Practice
            </Link>
            <Link className="button" href="/arcade/wallet#charm-credits">
              Cashier
            </Link>
          </nav>
        </section>
        {credits ? (
          <InsquigniationCredits key="real" initial={credits} />
        ) : (
          <>
            <ArcadeCreditReading mode="real" balance={null} />
            <p role="status">
              Real Credits are temporarily unavailable. Reload to check again,
              or choose Practice.
            </p>
          </>
        )}
      </div>
    );
  }
  const practiceView = await openPracticeWallet(access)
    .then(() => quizPracticeView(access))
    .catch(() => null);
  return (
    <div className="arcade-world arcade-machine-room" data-machine="broadcast">
      <section className="arcade-hero">
        <div>
          <p className="arcade-kicker">Ugly Labs Television</p>
          <h1>InSquigniation</h1>
        </div>
        <nav className="arcade-controls" aria-label="InSquigniation mode">
          {showReal && (
            <Link className="button" href="/arcade/insquigniation">
              Real Credits
            </Link>
          )}
          <Link
            className="button"
            href="/arcade/insquigniation?practice=1"
            aria-current="page"
          >
            Practice
          </Link>
        </nav>
      </section>
      {practiceView ? (
        <InsquigniationCredits
          key="practice"
          initial={practiceView}
          mode="practice"
        />
      ) : (
        <>
          <ArcadeCreditReading mode="practice" balance={null} />
          <p role="status">
            Practice is temporarily unavailable. Reload to check again.
          </p>
        </>
      )}
    </div>
  );
}
