import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured } from '@/server/arcade-bridge';
import { persistentPracticeEnabled } from '@/server/arcade-practice-ledger';
import { MawPractice } from '@/components/maw-practice';
export const dynamic = 'force-dynamic';
export default async function Page() {
  await requireArcade();
  const persistent = persistentPracticeEnabled();
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>Enter the Maw</h1>
        <p>
          {persistent
            ? 'Persistent practice credits only. No CHARM, prizes or redemption.'
            : 'Free practice points only. Nothing is saved.'}{' '}
          Rules use the recovered public client defaults.
        </p>
      </section>
      <MawPractice available={arcadeConfigured()} persistent={persistent} />
    </>
  );
}
