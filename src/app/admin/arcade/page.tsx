import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { arcadeAdminAccess, callArcade } from '@/server/arcade-bridge';
import { arcadeConfig, arcadeConfigStatus } from '@/server/arcade-config';
import { persistentPracticeEnabled } from '@/server/arcade-practice-ledger';
import { arcadeDripDiagnostics } from '@/server/arcade-drip-diagnostics';
import { ARCADE_CONTRACT_VERSION } from '@/domain/arcade-contract';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await adminActor())) notFound();
  const access = await arcadeAdminAccess();
  const cfg = arcadeConfig();
  const r = access && cfg ? await callArcade(access, 'status') : null;
  const flags = arcadeConfigStatus();
  const drip = access ? await arcadeDripDiagnostics() : null;
  return (
    <>
      <section className="page-heading">
        <p className="eyebrow">DIAGNOSTICS</p>
        <h1>Arcade bridge</h1>
        <p>Safe status only. No credentials or identifiers.</p>
      </section>
      <section className="panel">
        <p>Contract version: {ARCADE_CONTRACT_VERSION}</p>
        <p>Bridge: {cfg ? 'configured' : 'off (fails closed)'}</p>
        <p>
          Service:{' '}
          {r ? (r.ok ? 'reachable' : `failed (${r.reason})`) : 'not checked'}
        </p>
        <p>
          Admin collector session:{' '}
          {access ? 'verified' : 'no Discord admin identity'}
        </p>
        <ul>
          {Object.entries(flags).map(([k, v]) => (
            <li key={k}>
              {k}: {v ? 'set' : 'unset'}
            </li>
          ))}
        </ul>
      </section>
      {access && (
        <section className="panel">
          <h2>Persistent practice</h2>
          <Link className="button" href="/admin/arcade/higher">
            Higher or Uglier settings
          </Link>
          <Link className="button" href="/admin/arcade/minefield">
            Squig Portal Hunt settings
          </Link>
          <p>
            {persistentPracticeEnabled()
              ? 'Enabled — non-redeemable only'
              : 'Disabled'}
          </p>
          <p>
            Emergency stop: set ARCADE_PERSISTENT_PRACTICE_ENABLED to 0 on the
            web service. Real CHARM remains read-only.
          </p>
        </section>
      )}
      {access && (
        <section className="panel">
          <h2>Admin economy diagnostic</h2>
          <p>
            Separate from gameplay. One-time manual account transfer and return,
            default disabled.
          </p>
          <Link className="button" href="/admin/arcade/economy-test">
            Open economy test
          </Link>
        </section>
      )}
      {drip && (
        <section className="panel">
          <h2>DRIP synchronization</h2>
          {drip.available ? (
            <>
              <p>Alignment: {drip.reason}</p>
              <p>Web release: {drip.webCommit}</p>
              <p>Alignment release: {drip.alignmentCommit ?? 'None'}</p>
              <p>Alignment checked: {drip.alignmentAt ?? 'Never'}</p>
              <p>Last successful API read: {drip.lastSuccessAt ?? 'None'}</p>
              <p>Next permitted request: {drip.nextRequestAt ?? 'Unknown'}</p>
              <p>Monthly requests: {drip.monthRequests} / 30,000</p>
              <p>Last error: {drip.lastError ?? 'None recorded'}</p>
            </>
          ) : (
            <p>DRIP configuration or diagnostics unavailable.</p>
          )}
        </section>
      )}
    </>
  );
}
