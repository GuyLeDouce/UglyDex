'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';

type Operation = { id?: string; status: string; amount?: number };
const statusCopy: Record<string, string> = {
  reserved: 'Your claim is reserved. Check its status before starting another.',
  processing:
    'UglyBot is checking the payout. You can check this status again.',
  reconciliation: 'Your payout needs review. Give staff the reference below.',
  paid: 'DRIP confirmed the payout. UglyBot is finalizing your claim records.',
  conflict:
    'Your NFT rewards changed or another claim is in progress. Refresh your quote.',
  refresh:
    'Your quote changed or expired. Refresh it to confirm the current amount.',
  failed: 'DRIP declined this claim. Your accrued rewards remain available.',
  unavailable:
    'UglyBot could not verify this claim. Refresh your quote and try again.',
  empty: 'There is no whole $CHARM available to collect yet.',
  connection_required:
    'Check your Discord wallet and DRIP connection before claiming.',
  disabled: 'Web payouts are disabled. You can still collect through Discord.',
};
const resumable = new Set([
  'reserved',
  'processing',
  'reconciliation',
  'paid',
  'unknown',
]);
const number = new Intl.NumberFormat('en-CA');
const pendingKey = 'uglydex-claim-operation';
const changed = 'claim-operation-changed';
const requestSnapshot = () => localStorage.getItem(pendingKey) || '';
const emptySnapshot = () => '';
function subscribe(callback: () => void) {
  window.addEventListener(changed, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(changed, callback);
    window.removeEventListener('storage', callback);
  };
}
function storeRequest(id?: string) {
  if (id) localStorage.setItem(pendingKey, id);
  else localStorage.removeItem(pendingKey);
  window.dispatchEvent(new Event(changed));
}

export function ClaimAction({
  confirmation,
  amount,
  count,
  account,
}: {
  confirmation: string | null;
  amount: number;
  count: number;
  account: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const requestId = useSyncExternalStore(
    subscribe,
    requestSnapshot,
    emptySnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [result, setOperation] = useState<Operation | null>(null);
  const operation = result || (requestId ? { status: 'unknown' } : null);

  async function send(command: { requestId: string; confirmed?: string }) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const reply = await fetch('/api/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
      });
      if (!reply.ok) throw new Error('Claim status unavailable');
      const result: Operation | null = await reply.json();
      if (!result) {
        setOperation({ status: 'unknown' });
        return;
      }
      setOperation(result);
      if (!resumable.has(result.status)) storeRequest();
      if (result.status === 'completed') router.refresh();
    } catch {
      setOperation({ status: 'unknown' });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const pending = operation && resumable.has(operation.status);

  return (
    <>
      <div className="claim-actions">
        <button
          className="claim-submit"
          disabled={!confirmation || busy || Boolean(pending)}
          onClick={() => dialog.current?.showModal()}
        >
          Claim $CHARM
        </button>
        <button type="button" disabled={busy} onClick={() => router.refresh()}>
          Refresh quote
        </button>
      </div>
      <dialog
        ref={dialog}
        className="claim-dialog"
        aria-labelledby="claim-dialog-title"
      >
        <form method="dialog">
          <h2 id="claim-dialog-title">
            Collect {number.format(amount)} $CHARM?
          </h2>
          <p>
            {number.format(count)} eligible NFTs · DRIP account linked to{' '}
            {account}
          </p>
          <p>Your claim updates the same NFT records used by Discord.</p>
          <div className="claim-actions">
            <button autoFocus>Cancel</button>
            <button
              className="claim-submit"
              type="button"
              onClick={() => {
                if (!confirmation || inFlight.current) return;
                const id =
                  operation?.status === 'unknown' && requestId
                    ? requestId
                    : crypto.randomUUID();
                storeRequest(id);
                dialog.current?.close();
                void send({ requestId: id, confirmed: confirmation });
              }}
            >
              Collect my $CHARM
            </button>
          </div>
        </form>
      </dialog>
      <div className="claim-operation" role="status" aria-live="polite">
        {busy && <p>Collecting claim status…</p>}
        {operation?.status === 'completed' && (
          <p className="claim-celebration">
            <strong>CHARM collected!</strong> Your Squigs delivered{' '}
            {number.format(operation.amount ?? 0)} $CHARM.
          </p>
        )}
        {operation && operation.status !== 'completed' && (
          <p>
            {statusCopy[operation.status] ||
              'Payout status is unconfirmed. Check the status before trying again.'}
          </p>
        )}
        {operation?.id && <small>Receipt reference {operation.id}</small>}
      </div>
      {pending && (
        <div className="claim-actions">
          <button disabled={busy} onClick={() => void send({ requestId })}>
            Check claim status
          </button>
          {operation.status === 'unknown' && confirmation && (
            <button disabled={busy} onClick={() => dialog.current?.showModal()}>
              Review and confirm again
            </button>
          )}
        </div>
      )}
    </>
  );
}
