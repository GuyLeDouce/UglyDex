import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import '../arcade.css';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { practiceGameState } from '@/domain/arcade-practice-ledger';
import { arcadePlayer } from '@/server/arcade-page';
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
import { ArcadeCreditReading } from '@/components/arcade-runtime';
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
  const access = await arcadePlayer();
  if (!access)
    return (
      <div className="arcade-machine-room maw-room" data-machine="maw">
        <MawCabinet key="guest" />
      </div>
    );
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
  const liveEnabled = arcadeCanUseRealCredits(access) && mawCharmEnabled();
  const practiceMode = !liveEnabled || practice === '1';
  const practiceAvailable = persistentPracticeEnabled();
  const practiceWallet =
    practiceMode && practiceAvailable
      ? await openPracticeWallet(access).catch(() => null)
      : null;
  const pilot = practiceMode
    ? null
    : await mawPilotView(access).catch(() => null);
  const canReconcile =
    !practiceMode &&
    !pilot &&
    (await canReconcileMawDeposit(access).catch(() => false));

  return (
    <div className="arcade-machine-room maw-room" data-machine="maw">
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
              Cashier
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
      {(practiceMode ? !practiceWallet : !pilot) && (
        <ArcadeCreditReading
          mode={practiceMode ? 'practice' : 'real'}
          balance={null}
        />
      )}
      {practiceMode && practiceAvailable && practiceWallet === null && (
        <p role="status">
          Practice wallet is temporarily unavailable. Reload to reconnect.
        </p>
      )}
      {(practiceMode ? !!practiceWallet : !!pilot) && (
        <MawCabinet
          key={practiceMode ? 'practice' : 'charm'}
          pilot={pilot ?? undefined}
          practice={
            practiceWallet
              ? {
                  balance: Number(practiceWallet.units) / 8,
                  revision: practiceWallet.revision,
                  free: practiceGameState.parse(practiceWallet.gameState).free,
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
