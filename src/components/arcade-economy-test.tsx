'use client';

import { useCallback, useRef, useState } from 'react';
import type {
  EconomyTestCommand,
  EconomyTestStatus,
  TransferDiagnostic,
} from '@/domain/arcade-economy-test';

type Quote = {
  quoteId: string;
  leg: 'out' | 'return';
  amount: number;
  ownerBalance: string;
  recipientBalance: string;
  recipientMember: string;
  expiresAt: string;
  confirmation: string;
};
type View = {
  enabled: boolean;
  recipientConfigured: boolean;
  writerConfigured: boolean;
  amount: number;
  status: EconomyTestStatus;
  records: { action: string; time: string }[];
  quote?: Quote;
  nextRequestAt?: string | null;
  budgetAvailable?: boolean;
  monthlyBudgetExhausted?: boolean;
  lastDiagnostic?: TransferDiagnostic | null;
  dashboardReview?: { transactionId: string; armedAt: string } | null;
  restored?: boolean;
  ownerBalance?: string;
  recipientBalance?: string;
};
const endpoint = '/api/arcade/admin-economy-test';
const errors: Record<string, string> = {
  ALIGNMENT_REQUIRED: 'The current release has not verified the DRIP economy.',
  DISTINCT_TEST_RECIPIENT_REQUIRED:
    'A distinct approved DRIP test recipient is required.',
  VERIFIED_DRIP_MEMBER_REQUIRED:
    'The current owner does not have a verified DRIP member mapping.',
  TEST_DISABLED: 'Live testing is disabled or the write credential is missing.',
  DRIP_BUDGET_WAIT:
    'The shared DRIP request budget is busy. No new attempt was armed. Refresh status before trying again.',
  TRANSFER_OUTCOME_REVIEW_REQUIRED:
    'The attempt was armed. Its outcome needs manual review in DRIP. Do not repeat it.',
  BALANCE_RECONCILIATION_REQUIRED:
    'The observed balances do not match the expected change. Review the original transaction in DRIP.',
  QUOTE_INVALID_OR_ALREADY_USED:
    'The quote has expired or the test state has changed. Refresh status.',
  DASHBOARD_REVIEW_BLOCKED:
    'The saved attempt does not qualify for this review or already has different evidence.',
  INSUFFICIENT_TEST_BALANCE:
    'The sending account does not have the required balance.',
};

export function ArcadeEconomyTest() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [transactionId, setTransactionId] = useState('');
  const lock = useRef(false);

  const request = useCallback(async (command?: EconomyTestCommand) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setConfirmation('');
    setReviewed(false);
    try {
      const res = await fetch(endpoint, {
        method: command ? 'POST' : 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: command ? { 'Content-Type': 'application/json' } : {},
        body: command ? JSON.stringify(command) : undefined,
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? 'DIAGNOSTIC_UNAVAILABLE');
      setView(result as View);
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(
        errors[code] ??
          'Diagnostic unavailable. Refresh status before taking another action.',
      );
      // Only refresh the read-only status, never repeat a failed write.
      setView(null);
      if (
        code === 'DRIP_BUDGET_WAIT' ||
        code === 'TRANSFER_OUTCOME_REVIEW_REQUIRED'
      ) {
        try {
          const status = await fetch(endpoint, {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (status.ok) setView((await status.json()) as View);
        } catch {
          // The original error remains visible.
        }
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  const quote = view?.quote;
  return (
    <section className="panel">
      <h2>One-time round trip</h2>
      <p>
        Fixed amount: 10 CHARM. Only the configured accounts and currency are
        permitted. Neither game can access this operation.
      </p>
      <p>
        A matching provider response is an acknowledgment, not proof of a unique
        transaction ID. Compare the provider records yourself. If any attempt is
        uncertain, stop and review; no retry or automatic return is available.
      </p>
      <button className="button" disabled={busy} onClick={() => void request()}>
        Refresh status
      </button>
      {view && (
        <>
          <dl>
            <dt>Live test</dt>
            <dd>{view.enabled ? 'Enabled' : 'Disabled'}</dd>
            <dt>Approved recipient configured</dt>
            <dd>{view.recipientConfigured ? 'Yes' : 'No'}</dd>
            <dt>Separate write credential configured</dt>
            <dd>{view.writerConfigured ? 'Yes' : 'No'}</dd>
            <dt>Round-trip state</dt>
            <dd>
              {view.status === 'complete'
                ? 'Both legs acknowledged; final observation pending'
                : view.status.replaceAll('_', ' ')}
            </dd>
          </dl>
          <p>
            DRIP request budget at last observation:{' '}
            {view.budgetAvailable ? 'Available' : 'Unavailable'}.
            {view.monthlyBudgetExhausted && ' Monthly request limit reached.'}
            {!view.monthlyBudgetExhausted && view.nextRequestAt && (
              <>
                {' '}
                Earliest next request:{' '}
                {new Date(view.nextRequestAt).toLocaleString()}.
              </>
            )}{' '}
            Background synchronization may change availability. Refresh status
            to update this observation.
          </p>
          {view.lastDiagnostic ? (
            <div>
              <h3>Last provider response diagnostic</h3>
              <dl>
                <dt>Leg</dt>
                <dd>{view.lastDiagnostic.leg}</dd>
                <dt>Stage</dt>
                <dd>{view.lastDiagnostic.stage.replaceAll('_', ' ')}</dd>
                <dt>HTTP status</dt>
                <dd>{view.lastDiagnostic.httpStatus ?? 'Not observed'}</dd>
                <dt>Response size</dt>
                <dd>{view.lastDiagnostic.responseBytes ?? 'Not observed'}</dd>
                <dt>Content type</dt>
                <dd>{view.lastDiagnostic.contentType}</dd>
              </dl>
              {view.lastDiagnostic.receiptShape && (
                <p>
                  Receipt shape: {view.lastDiagnostic.receiptShape.shape}.{' '}
                  {view.lastDiagnostic.receiptShape.fields
                    .map((field) => field.field + ': ' + field.type)
                    .join('; ')}
                </p>
              )}
              <p>Only sanitized metadata is shown, never provider secrets.</p>
            </div>
          ) : view.status === 'review_required' ? (
            <p>
              No detailed provider response was retained for the original
              attempt. The recorded dashboard evidence remains available.
            </p>
          ) : null}
          {view.status === 'review_required' && (
            <p role="alert">
              An attempt is blocked for review. No further transfer is allowed.
              Inspect the authoritative DRIP records before taking any action.
            </p>
          )}
          {view.status === 'review_required' && view.dashboardReview && (
            <p>
              Owner-reviewed outbound DRIP record:{' '}
              <code>{view.dashboardReview.transactionId}</code>. This is not an
              API acknowledgment. The transfer lock remains in place.
            </p>
          )}
          {view.status === 'review_required' &&
            !view.dashboardReview &&
            view.records.length === 1 &&
            view.records[0].action === 'ECONOMY_TEST_ARM_OUT' && (
              <div>
                <h3>Record dashboard evidence</h3>
                <label>
                  DRIP transaction ID
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => {
                      setTransactionId(e.target.value.trim());
                      setReviewed(false);
                    }}
                    maxLength={24}
                    autoComplete="off"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />{' '}
                  I reviewed the 10 CHARM outbound transfer from my account to
                  the configured treasury in DRIP.
                </label>
                <button
                  className="button"
                  disabled={
                    busy || !reviewed || !/^[a-f0-9]{24}$/i.test(transactionId)
                  }
                  onClick={() =>
                    void request({
                      action: 'record_dashboard',
                      transactionId,
                      reviewed: true,
                    })
                  }
                >
                  Record evidence only
                </button>
                <p>No transfer will be sent or unlocked.</p>
              </div>
            )}
          {!quote &&
            view.recipientConfigured &&
            view.status === 'not_started' && (
              <button
                className="button"
                disabled={busy}
                onClick={() => void request({ action: 'prepare', leg: 'out' })}
              >
                Read both balances and prepare outbound test
              </button>
            )}
          {!quote &&
            view.recipientConfigured &&
            view.status === 'outstanding' && (
              <button
                className="button"
                disabled={busy}
                onClick={() =>
                  void request({ action: 'prepare', leg: 'return' })
                }
              >
                Read both balances and prepare return
              </button>
            )}
          {view.status === 'complete' && (
            <button
              className="button"
              disabled={busy}
              onClick={() => void request({ action: 'inspect' })}
            >
              Check restored balances (read only)
            </button>
          )}
          {view.restored !== undefined && (
            <p>
              {view.restored
                ? 'Both observed balances match the original observations.'
                : 'Observed balances differ from the original observations. Review in DRIP.'}
            </p>
          )}
          {quote && (
            <div>
              <h3>{quote.leg === 'out' ? 'Outbound' : 'Return'} quote</h3>
              <p>
                Approved recipient DRIP ID: <code>{quote.recipientMember}</code>
              </p>
              <p>
                Owner: {quote.ownerBalance} CHARM. Recipient:{' '}
                {quote.recipientBalance} CHARM.
              </p>
              <p>Expires: {new Date(quote.expiresAt).toLocaleTimeString()}</p>
              <label>
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(e) => setReviewed(e.target.checked)}
                />{' '}
                I have verified both accounts and the amount in DRIP.
                {quote.leg === 'return' &&
                  ' I reviewed the outbound transfer in DRIP.'}
              </label>
              <label>
                Type {quote.confirmation}
                <input
                  type="text"
                  autoComplete="off"
                  value={confirmation}
                  disabled={busy}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
              </label>
              <button
                className="button"
                disabled={
                  busy ||
                  !reviewed ||
                  confirmation !== quote.confirmation ||
                  !view.enabled ||
                  !view.writerConfigured
                }
                onClick={() =>
                  void request({
                    action: 'send',
                    reviewed: true,
                    quoteId: quote.quoteId,
                    confirmation:
                      quote.leg === 'out' ? 'SEND 10 CHARM' : 'RETURN 10 CHARM',
                  })
                }
              >
                Confirm {quote.leg === 'out' ? 'outbound transfer' : 'return'}
              </button>
            </div>
          )}
          <h3>Durable operation history</h3>
          {view.records.length ? (
            <ul>
              {view.records.map((r, i) => (
                <li key={i}>
                  {r.action} — {r.time}
                </li>
              ))}
            </ul>
          ) : (
            <p>No transfer attempts.</p>
          )}
        </>
      )}
      {busy && <p role="status">Checking diagnostic…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
