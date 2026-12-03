# Owner-only account transfer diagnostic

This is not a game feature. It cannot add Maw credits, grant rewards, enable
redeemable play, or exchange CHARM. The existing DRIP read-only wallet and
both practice games are unchanged.

## Prerequisites

Before enabling, review the code, pass CI, and verify the deployment and DRIP
economy alignment for that release. Obtain a distinct, owner-controlled DRIP
test account in the same realm/currency; verify both accounts in DRIP. Do not
guess a treasury, use another collector's account, or substitute a bot's
Discord ID for a DRIP member ID. Review the write permission and the current
DRIP account transfer documentation. Use a credential authorized specifically
for the diagnostic; do not broaden the existing reader's permission.

Only on the web service, with the diagnostic disabled, configure:

- ARCADE_ECONOMY_TEST_RECIPIENT_DRIP_ID: reviewed, distinct test member ID
- ARCADE_ECONOMY_TEST_WRITE_API_KEY: approved server-side credential
- ARCADE_ECONOMY_TEST_ENABLED: 0 (default/unset also disables transfers)

Never paste API keys into GitHub, chat, a quote, or evidence. An existing
approved credential may be referenced securely if its scope has been
independently verified.

Open /admin/arcade/economy-test using the verified Discord owner session.
Read both actual balances and inspect the fixed 10 CHARM outbound quote.
Preparation is read-only with respect to DRIP, even while the switch is off.

## Controlled live acceptance

Only after separate operator approval of the recipient and credential, set
ARCADE_ECONOMY_TEST_ENABLED=1 and apply the web-service configuration
deployment. Recheck current alignment and prepare a fresh quote. Confirm
the accounts and type SEND 10 CHARM. The quote expires after two minutes.
A busy shared budget blocks arming; no request is sent. An accepted send
records an arm in OperationalAudit before network I/O.

Review the actual transfer in DRIP before preparing the return. Both
observed balances must match the expected 10 CHARM difference, and the
saved identities, realm and currency must match. Type RETURN 10 CHARM
to authorize the single reverse request. Review the final provider
records and read both balances again. Balance comparisons corroborate
but do not prove settlement: other activity can affect them. A matching
200 response is acknowledgment, not a proven transaction ID.

The operation is limited to one outbound and one return attempt per
realm/currency for the lifetime of this diagnostic. No new migration:
the existing OperationalAudit records are append-only and the arm is
serialized under an advisory lock. An uncertain outcome (including crash
after arming, network failure, non-200, inconsistent receipt or failure
to persist acknowledgment) blocks further transfers. There is no retry,
reset, mint, fallback, or automatic return. Do not delete audit rows
to force a resend; use DRIP's authoritative records for manual recovery.
If unrelated activity changes either balance, the automatic return path
remains blocked and needs manual review.

Disable the flag after testing. This is a deployment-based switch, not
an instantaneous cancellation of a previously armed request. No real
transactions are exercised in CI. Mocked tests are not proof of live
permissions, provider settlement semantics or a successful round trip.
No gameplay connection is authorized by this diagnostic.

## Dashboard-only evidence

When an outbound attempt is armed but lacks a provider acknowledgment, the
owner can record the full DRIP dashboard transaction ID after a five-minute
review hold. The owner must personally compare the direction, amount, and
configured treasury to the displayed transaction. This appends an immutable
owner-reviewed evidence record. It is not independent API verification or
an acknowledgment, and it does not unlock either transfer leg. Repeating
the same evidence is idempotent; a different ID is rejected. The control
works with live testing disabled. Do not delete audit history or make a
second transfer to try to recover a lost response.

## Response observability

A matching HTTP 200 receipt is still required. A complete matching receipt
inside a data envelope is also recognized, provided outer fields do not
contradict it. A generic success response, asynchronous acknowledgment,
empty body, conflicting identity or amount, or malformed response remains
blocked for review. The original production response was not retained; the
new parser is not proof that its format caused that incident.

New attempts retain only sanitized diagnostic metadata: stage, HTTP status,
bounded response size, content-type category, and presence/type of known
receipt fields. Raw response bodies, error messages, headers and credentials
are not retained. A diagnostic does not change the transfer state. The
status view displays a snapshot of the shared budget and earliest next
request time; this is not a reservation. A failed write is never retried by
the browser. The original owner-reviewed evidence remains separate from
automatic acknowledgments, and neither leg is unlocked by this update.

Run the mocked provider tests before considering any new live diagnostic.
Keep the existing transfer switch disabled. No gameplay access is added.
