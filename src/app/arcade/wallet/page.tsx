import '../arcade.css';
import { requireArcade } from '@/server/arcade-page';
import { dripBalanceView } from '@/server/arcade-wallet';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const access = await requireArcade();
  const drip = await dripBalanceView(access.collectorId);
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">UGLY ARCADE</p>
        <h1>Wallet</h1>
        <p>
          CHARM is DRIP virtual points redeemable for NFTs. DRIP is the
          authoritative balance.
        </p>
      </section>
      <div className="arcade-grid">
        <section className="panel">
          <h2>$CHARM (DRIP, read-only)</h2>
          {drip.available ? (
            <p>
              {drip.balance} CHARM
              {drip.observedAt && ` · observed ${drip.observedAt.slice(0, 10)}`}
            </p>
          ) : (
            <p role="status">Balance unavailable. Nothing is estimated.</p>
          )}
        </section>
        <section className="panel">
          <h2>Maw credits</h2>
          <p>0. There are no grants, resets or expiry.</p>
          <button className="button" disabled>
            Exchange disabled
          </button>
          <p className="arcade-muted">
            The intended 1:1 exchange is not active. It needs separate technical
            and compliance verification.
          </p>
        </section>
      </div>
    </>
  );
}
