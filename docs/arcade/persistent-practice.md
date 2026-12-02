# Owner-only persistent Arcade practice

This is an isolated, non-redeemable test ledger. **Never** deposit or withdraw
CHARM, mint rewards, grant marketplace entitlements, or attach an NFT prize to
practice credits. The existing DRIP balance is a separate read-only observation.
Nothing in this release changes UglyBot, The-Gauntlet Discord bot, the legacy
Arcade reward flow, or the existing production economy.

## Rollout

1. Require CI to pass, including typecheck, production build, browser fixture,
   owner-only API checks and disposable PostgreSQL migration/settlement tests.
2. Merge and deploy UglyDex through its usual migration process. The two additive
   tables belong exclusively to UglyDex. Existing data is not reset.
3. Set `ARCADE_PERSISTENT_PRACTICE_ENABLED=1` on the **UglyDex web service** after
   successful validation. Default/unset/0 disables all persistent mutations.
4. Sign in as the configured Discord owner. Open Wallet. Initial practice
   balance is 0. To test, explicitly confirm and add 1–10,000 non-redeemable
   credits. This is manual test funding, not a real CHARM grant or exchange.
5. Open Enter the Maw. Check a spin, free-spin continuation, activity history,
   and refresh. Restart/redeploy only in a controlled test window and verify
   persistence. Check CHARM before/after: no practice action changes it.

The existing free practice path remains available when the persistent feature is
disabled. The new ledger uses an eighth-credit unit, a stable verified Discord
owner key, per-owner transaction serialization and monotonically increasing
revision numbers. An identical retry of the most recent operation replays its
stored result. Conflicting revisions require refresh. The server uses stored
bonus state and the signed stateless practice engine; no client-supplied
balance, award, identity or portal state is accepted. A spin's debit, award,
new state, outcome and history commit atomically. The wallet displays the last
20 history entries; the ledger retains all entries. Current practice engine
rules remain provisional (recovered public defaults, natural portals only,
bounded free spins); the original production backend was not recovered.

## Emergency stop

Set `ARCADE_PERSISTENT_PRACTICE_ENABLED=0` on the UglyDex web service and apply
the configuration deployment. The guard rejects persistent mutations; old
balances and history remain intact. This is a deployment-based switch, not an
instant distributed kill switch. The existing free preview remains available.
No reset endpoint or CHARM transaction endpoint is introduced.

## Evidence

The checked-in tests cover zero starting balance, exact arithmetic, request
validation, authorized scope, duplicate/concurrent settlement, insufficient
funds, rollback on an unavailable engine and simulated browser persistence.
Production owner testing is still necessary after CI; a successful build alone
does not establish the database migration or runtime checks passed.
