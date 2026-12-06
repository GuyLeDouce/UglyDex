import '../arcade.css';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import {
  canReconcileMawDeposit,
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
  }>;
}) {
  const access = await requireArcade();
  const { rehearsal, nudge, cascade, charm } = await searchParams;
  if ([rehearsal, nudge, cascade].some((value) => value === '1')) {
    redirect('/arcade/enter-the-maw');
  }
  const pilot = await mawPilotView(access).catch(() => null);
  const charmMode = charm === '1';
  const canReconcile =
    !pilot && (await canReconcileMawDeposit(access).catch(() => false));
  if (charmMode && !pilot) redirect('/arcade/enter-the-maw');
  return (
    <>
      {pilot && (
        <nav className="arcade-controls" aria-label="Maw credit mode">
          <Link
            className="button"
            href="/arcade/enter-the-maw"
            aria-current={!charmMode ? 'page' : undefined}
          >
            Practice
          </Link>
          <Link
            className="button"
            href="/arcade/enter-the-maw?charm=1"
            aria-current={charmMode ? 'page' : undefined}
          >
            CHARM pilot
          </Link>
          {charmMode && (
            <Link className="button" href="/arcade/wallet#charm-credits">
              Buy or sell credits
            </Link>
          )}
        </nav>
      )}
      {canReconcile && <ArcadeMawReconcile />}
      <MawCabinet
        key={charmMode ? 'charm' : 'practice'}
        pilot={charmMode ? (pilot ?? undefined) : undefined}
      />
    </>
  );
}
