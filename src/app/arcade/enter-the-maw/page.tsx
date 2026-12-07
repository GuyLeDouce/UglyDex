import '../arcade.css';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import {
  openPracticeWallet,
  persistentPracticeEnabled,
} from '@/server/arcade-practice-bank';
import {
  canReconcileMawDeposit,
  mawCharmEnabled,
  mawPilotView,
} from '@/server/arcade-maw-pilot';
import { ArcadeMawReconcile } from '@/components/arcade-maw-reconcile';
import { MawCabinet } from '@/components/maw-cabinet';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    rehearsal?: string;
    nudge?: string;
    cascade?: string;
    charm?: string;
    practice?: string;
  }>;
}) {
  const access = await requireArcade();
  const { rehearsal, nudge, cascade, charm, practice } = await searchParams;
  const cabinet = '/arcade/enter-the-maw';
  const practiceCabinet = cabinet + '?practice=1';
  if (
    charm === '0' ||
    [rehearsal, nudge, cascade].some((value) => value === '1')
  ) {
    redirect(practiceCabinet);
  }
  if (charm === '1') redirect(practice === '1' ? practiceCabinet : cabinet);
  const liveEnabled = mawCharmEnabled();
  const practiceMode = !liveEnabled || practice === '1';
  const practiceAvailable = persistentPracticeEnabled();
  if (practiceMode && practiceAvailable)
    await openPracticeWallet(access).catch(() => undefined);
  const pilot = practiceMode
    ? null
    : await mawPilotView(access).catch(() => null);
  const canReconcile =
    !practiceMode &&
    !pilot &&
    (await canReconcileMawDeposit(access).catch(() => false));

  return (
    <>
      {liveEnabled && (
        <nav className="arcade-controls" aria-label="Maw credit mode">
          <Link
            className="button"
            href={cabinet}
            aria-current={!practiceMode ? 'page' : undefined}
          >
            Real Credits
          </Link>
          <Link
            className="button"
            href={practiceCabinet}
            aria-current={practiceMode ? 'page' : undefined}
          >
            Practice
          </Link>
          {!practiceMode && pilot && (
            <Link className="button" href="/arcade/wallet#charm-credits">
              Buy or sell credits
            </Link>
          )}
        </nav>
      )}
      {canReconcile && <ArcadeMawReconcile />}
      {!practiceMode && !pilot && !canReconcile && (
        <p role="status">
          Real Credits are temporarily unavailable. Reload to check again, or
          choose Practice.
        </p>
      )}
      {practiceMode && !practiceAvailable && (
        <p role="status">Practice is paused.</p>
      )}
      {(practiceMode ? practiceAvailable : !!pilot) && (
        <MawCabinet
          key={practiceMode ? 'practice' : 'charm'}
          pilot={pilot ?? undefined}
        />
      )}
    </>
  );
}
