import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAddress, isAddress, zeroAddress } from 'viem';
import { adminActor } from '@/server/admin';
import { SQUIGS_CONTRACT } from '@/domain/validation';
import { inspect } from './status';
import Controls from './controls';
import s from './panel.module.css';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Portal Administration',
  robots: { index: false, follow: false },
};
const steps = [
  [
    '01',
    'Deploy paused',
    'Deployment wallet',
    'PortalExchange(adminCollector)',
    'Pending an independent audit and a separate admin collector address. Verify the deployed bytecode, pilot, collection, treasury, toll and paused state before any permissions.',
  ],
  [
    '02',
    'Prepare the supplemental list',
    'Collection owner',
    'createList → addAccountsToList',
    'Record the new list ID. Only the verified Portal contract belongs on that list. Never add the treasury or collector as an operator.',
  ],
  [
    '03',
    'Preserve the default policy',
    'Collection owner',
    'setRulesetOfCollection → applyListToCollection',
    'The fork kept ruleset 0 and enabled the supplemental list flag before applying the new list. Recheck default operators, direct transfers, a blocked operator and rollback before signing.',
  ],
  [
    '04',
    'Rehearse a single exchange',
    'Treasury + pilot',
    'approve × 2 → setPaused(false) → exchange → setPaused(true)',
    'Each wallet approves only its chosen token. Confirm both IDs, equal or lower incoming rarity, matching OG status, fresh epoch and deadline. Verify both owners and the exact treasury payment after settlement.',
  ],
];
export default async function Page() {
  if (!(await adminActor())) notFound();
  const a = process.env.PORTAL_OWNER_ADDRESS ?? '',
    b = process.env.PORTAL_TREASURY_ADDRESS ?? '';
  if (
    !isAddress(a) ||
    !isAddress(b) ||
    getAddress(a) === getAddress(b) ||
    getAddress(a) === zeroAddress ||
    getAddress(b) === zeroAddress
  )
    return <main>Wallet configuration unavailable. Trading disabled.</main>;
  const owner = getAddress(a),
    treasury = getAddress(b);
  const ids = (process.env.PORTAL_REHEARSAL_IDS ?? '').split(',').map(Number);
  const data = await inspect(owner, treasury, ids);
  const clear = data?.matches && data.inventory;
  return (
    <main className={s.panel}>
      <div className={s.line}>
        <Link href="/admin">← Admin</Link>
        <Link href="/admin/portal">Open rehearsal ↗</Link>
      </div>
      <section className={s.hero}>
        <small>UGLY LABS　 /　 PRIVATE PILOT</small>
        <h1>Portal Administration</h1>
        <p>
          <b>Trading disabled</b> · No live Portal configured
        </p>
        <div className={s.metrics}>
          <div>
            Vault<strong>{data?.balance ?? '—'}</strong>Squigs
          </div>
          <div>
            Default list<strong>{data?.accounts.length ?? '—'}</strong>operators
          </div>
          <div>
            Pilot toll<strong>0.0005</strong>ETH + gas
          </div>
        </div>
      </section>
      <section>
        <div className={s.line}>
          <h2 data-alert={!clear}>
            {!data
              ? 'Ethereum check unavailable'
              : clear
                ? 'Snapshot matches baseline'
                : 'Review changes'}
          </h2>
          <form action="/admin/portal/manage" method="get">
            <button>↻ Refresh</button>
          </form>
        </div>
        {!data ? (
          <p>
            Live ownership and restrictions could not be confirmed. Retry before
            relying on the preview.
          </p>
        ) : (
          <>
            <p>
              Ethereum · Block {data.block} ·{' '}
              {new Date(data.time).toISOString().replace('T', ' ').slice(0, 19)}{' '}
              UTC
            </p>
            {!data.matches && (
              <p role="alert">
                Owner or policy differs from the tested configuration. Stop and
                compare before proceeding.
              </p>
            )}
            {!data.inventory && (
              <p role="alert">
                Vault balance or ownership differs from the rehearsal.
                Unconfirmed IDs {data.missing.join(', ') || 'none'}.
              </p>
            )}
            <details>
              <summary>Transfer policy &amp; default operators</summary>
              <p>
                Ruleset {data.rule} · List {data.list} · Flags {data.flags} ·
                Options {data.extra} · Token type {data.tokenType}
              </p>
              Collection<code>{SQUIGS_CONTRACT}</code>On-chain owner
              <code>{data.actualOwner}</code>Active validator
              <code>{data.active}</code>Default ruleset contract
              <code>{data.ruleset}</code>
              Default operator addresses
              {data.accounts.map((x) => (
                <code key={x}>{x}</code>
              ))}
            </details>
            <details>
              <summary>
                {ids.length - data.missing.length} of {ids.length} rehearsal IDs
                confirmed
              </summary>
              <div className={s.tokens}>
                {ids.map((id) => (
                  <span data-alert={data.missing.includes(id)} key={id}>
                    #{id}
                  </span>
                ))}
              </div>
            </details>
          </>
        )}
      </section>
      <section>
        <h2>Wallet roles</h2>
        <p>Configured owner · Collection permissions</p>
        <code>{owner}</code>
        <p>Treasury · Inventory, tolls and pause authority</p>
        <code>{treasury}</code>
        <Controls owner={owner} treasury={treasury} />
      </section>
      <section>
        <small>PREVIEW ONLY</small>
        <h2>Launch sequence</h2>
        <p>
          Independent review and pilot wallet pending. No signing or
          broadcasting is available here.
        </p>
        {steps.map(([n, name, role, call, description]) => (
          <details key={n}>
            <summary>
              {n}　{name}
            </summary>
            <p>{role}</p>
            <code>{call}</code>
            <p>{description}</p>
          </details>
        ))}
      </section>
      <section className={s.safety}>
        <details>
          <summary>Emergency rollback plan</summary>
          <p>
            No live pilot is configured. These actions are unavailable in this
            preview.
          </p>
          <ol>
            <li>Treasury pauses the contract and confirms the new epoch.</li>
            <li>
              List owner removes only the Portal address from the supplemental
              list.
            </li>
            <li>
              Both wallets revoke any unused token approvals. Pausing alone
              leaves approvals intact.
            </li>
            <li>
              Recheck inventory, default operators and Portal denial before
              reopening.
            </li>
          </ol>
        </details>
      </section>
    </main>
  );
}
