import '../arcade.css';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured } from '@/server/arcade-bridge';
import { persistentPracticeEnabled } from '@/server/arcade-practice-ledger';
import { MawPractice } from '@/components/maw-practice';
import { MawNudgePreview } from '@/components/maw-nudge-preview';
export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    rehearsal?: string;
    nudge?: string;
    cascade?: string;
  }>;
}) {
  await requireArcade();
  const params = await searchParams;
  const rehearsal = params.rehearsal === '1';
  if (params.nudge === '1' || params.cascade === '1') {
    const mode = params.cascade === '1' ? 'cascade' : 'nudge';
    return (
      <>
        <section className="page-heading">
          <p className="eyebrow">UGLY ARCADE</p>
          <h1>Enter the Maw — {mode === 'cascade' ? 'Cascade' : 'Nudge'}</h1>
        </section>
        <MawNudgePreview key={mode} mode={mode} />
      </>
    );
  }
  const persistent = persistentPracticeEnabled() && !rehearsal;
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>{rehearsal ? 'Feeding Frenzy rehearsal' : 'Enter the Maw'}</h1>
        <p>
          {rehearsal
            ? 'Unsaved bonus rehearsal. No practice balance, archive or statistics change.'
            : persistent
              ? 'Persistent practice credits only. No CHARM, prizes or redemption.'
              : 'Free practice points only. Nothing is saved.'}{' '}
          Rules use the recovered public client defaults.
        </p>
      </section>
      <div className="arcade-controls arcade-mode-actions">
        <Link className="button" href="/arcade/enter-the-maw?cascade=1">
          Play Maw Cascade
        </Link>
        <Link className="button" href="/arcade/enter-the-maw?nudge=1">
          Try Maw Nudge preview
        </Link>
        <Link
          className="button"
          href={
            rehearsal
              ? '/arcade/enter-the-maw'
              : '/arcade/enter-the-maw?rehearsal=1'
          }
        >
          {rehearsal
            ? 'Return to persistent practice'
            : 'Rehearse Feeding Frenzy'}
        </Link>
        {rehearsal && (
          <Link className="button" href="/arcade/wallet">
            Wallet
          </Link>
        )}
      </div>
      <MawPractice
        available={arcadeConfigured()}
        persistent={persistent}
        rehearsal={rehearsal}
      />
    </>
  );
}
