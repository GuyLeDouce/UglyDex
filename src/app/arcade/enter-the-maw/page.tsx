import '../arcade.css';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured } from '@/server/arcade-bridge';
import { persistentPracticeEnabled } from '@/server/arcade-practice-ledger';
import { MawPractice } from '@/components/maw-practice';
export const dynamic = 'force-dynamic';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ rehearsal?: string }>;
}) {
  await requireArcade();
  const rehearsal = (await searchParams).rehearsal === '1';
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
