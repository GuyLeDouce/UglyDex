import { notFound } from 'next/navigation';
import { adminActor } from '@/server/admin';
import { arcadeAccess, callArcade } from '@/server/arcade-bridge';
import { arcadeConfig, arcadeConfigStatus } from '@/server/arcade-config';
import { ARCADE_CONTRACT_VERSION } from '@/domain/arcade-contract';
export const dynamic = 'force-dynamic';
export default async function Page() {
  if (!(await adminActor())) notFound();
  const access = await arcadeAccess();
  const cfg = arcadeConfig();
  const r = access && cfg ? await callArcade(access, 'status') : null;
  const flags = arcadeConfigStatus();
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
    </>
  );
}
