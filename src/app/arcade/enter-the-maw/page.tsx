import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured } from '@/server/arcade-bridge';
import { ArcadeLiveCharm } from '@/components/arcade-live-charm';
import { MawPractice } from '@/components/maw-practice';
export const dynamic = 'force-dynamic';
export default async function Page() {
  await requireArcade();
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>Enter the Maw — free practice</h1>
        <p>
          Practice points have no value, no balance and no CHARM. Rules are the
          public client defaults, not confirmed live settings.
        </p>
      </section>
      <ArcadeLiveCharm />
      <MawPractice available={arcadeConfigured()} />
    </>
  );
}
