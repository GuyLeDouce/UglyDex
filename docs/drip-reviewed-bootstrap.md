# Initial DRIP economy alignment

The ecosystem worker can initialize missing alignment evidence using a separately
reviewed configuration supplied by the operator. This is not a transfer feature
and does not mark CHARM synchronization or the launch gate as verified by itself.

## Operator review

Compare the actual UglyBot guild settings (Discord: `/setup-verification` →
View Config) and The-Gauntlet service's `DRIP_REALM_ID` and
`DRIP_REALM_POINT_ID`. They must describe the same DRIP realm and currency as
UglyDex. Never use API tokens as the reviewed identifiers.

On the **UglyDex-ecosystem** worker only, configure the optional
`DRIP_REVIEWED_BOT_BINDINGS` JSON environment variable:

```json
{
  "uglyBotRealm": "<reviewed UglyBot realm ID>",
  "uglyBotCurrency": "<reviewed UglyBot currency ID>",
  "gauntletRealm": "<reviewed Gauntlet realm ID>",
  "gauntletCurrency": "<reviewed Gauntlet currency ID>"
}
```

Do not derive these values from the UglyDex settings alone. All four must be
independently reviewed and match the configured economy. Existing verification
and authentication credentials remain unchanged.

Deploy the web service and ecosystem worker from the same tested revision.
Railway's injected Git revision takes precedence over a stale manual
`APP_COMMIT` pin. Off Railway, the explicit pin remains the fallback.

## Verification

The worker checks the existing deployment/database identity, then runs the
existing budgeted GET-only realm and currency proof. It does not write DRIP
balances or issue a payout. Initial evidence is stored only after the actual
proof succeeds; neither the variable nor the configuration comparison is proof.

Watch for `ALIGNMENT_REVALIDATED`, followed by successful synchronization
and fresh observations. `/admin/arcade` displays the alignment release and
timestamp, last successful API read, request budget and safe error codes.
A successful deployment is not evidence that the live verification passed.

If `DRIP_REVIEWED_BINDINGS_NOT_APPLICABLE` appears, inspect the four reviewed
values and existing evidence. Do not delete rejected or inconsistent evidence
to force the bootstrap. If the currency catalog is forbidden, the existing
verification requires a fresh exact resolved member proof; it fails closed if
none is available. Provider permissions, rate limits and database binding still
apply.

After successful initialization, the variable may be removed from the worker;
the existing revalidation path uses the stored reviewed proof on new releases.
No exchange, redeemable game credit, wagering or cash-out feature is introduced
by this change. The public CHARM_DRIP launch gate still requires its full
existing validation.
