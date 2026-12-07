# Arcade tab runbook

## Behavior

- Tab, `/arcade/*`, `/admin/arcade` and `/api/arcade/*` exist only for the single configured admin owner signed in with Discord OAuth (`adminActor()` plus the collector's authenticated Discord identity), re-checked on every render and request. Everyone else gets 404.
- No public flag. The bridge is off unless all `ARCADE_*` variables (see contract.md) are set; unset means the pages show "unavailable" and no call is made.
- Responses are `private, no-store`; pages are dynamic; no data is prefetched or cached. POST routes require the canonical Origin, JSON content type and a non-cross-site Fetch-Metadata value, and share the DB-backed rate limit (120/min per collector).
- Wallet page shows the already-synced DRIP `CharmBalance` row read-only (only if current), else "unavailable". Exchange is a disabled button; no exchange endpoint exists. UglyDex writes nothing upstream and touches no identity, import, XP or achievement code.

## Admin policy (unchanged, not weakened)

`adminActor()` accepts only a session whose recorded `authMethod` is `DISCORD_OAUTH` and whose `credentialFingerprint` equals the keyed hash of `DISCORD_OAUTH:<owner id>`, for the one owner returned by `configuredAdminOwner` (exactly one valid Discord id in `ADMIN_OWNER_DISCORD_ID`/`ADMIN_DISCORD_IDS`; zero or several means nobody is admin). Sessions therefore do track credential provenance for this check: wallet sessions, null-provenance legacy sessions and other Discord ids fail. The Arcade additionally requires a `DISCORD_OAUTH` collector session (a `WORK_ADMIN` work-invite session is admin elsewhere but is refused for Arcade, because the bridge needs the owner's authenticated Discord identity). There is no multi-admin allowlist today.

## Native InSquigniation practice

Four same-origin routes under `/api/arcade/insquigniation/practice/{active,start,choice,advance}` run the admin guard, CSRF checks (canonical Origin, JSON, non-cross-site), 1 KiB body cap, strict DTO parse, then the signed bridge, then a whitelist response DTO labelled non-redeemable. No token or upstream address reaches the browser. Scores are practice only; legacy standalone game, rewards and leaderboard are untouched. Artwork: 15 office scenes in `public/arcade/office/*.webp`, resized from the Imgur URLs listed in the Arcade repo's `public/game-data.js` (`OFFICE_IMAGES`); the Arcade repo itself does not commit these originals, so I could not verify them against masters.

## Assets

`public/arcade/*.webp` are copied from the committed Arcade assets (provenance: `maw-provenance.md`). Art licence for use outside the original site is unconfirmed by the owner; no licence is claimed.

## Rollback

Fastest first: unset `UGLYDEX_BRIDGE_SECRET` on Arcade (every `/internal/uglydex/*` path 404s), or unset `ARCADE_BRIDGE_ENABLED` on UglyDex (status 503, pages show unavailable, no upstream call), or revert the PR. Rotation: set a new secret and key id on both services together. No schema, data or worker changes exist in either PR, so nothing needs undoing.

## Coordinated rollout (exact order; nothing has been done in production)

Tested pair: UglyDex PR #128 and Arcade PR #4 at `88d45daa7d29956b449c256eb70ad3dd4f73e540`.

1. Merge Arcade PR #4 to Arcade `main` first. With no bridge variables it changes nothing except 404s under `/internal/uglydex/`. Check: Arcade `/health` still 200, lobby, both games, OAuth redirect unchanged; `/internal/uglydex/v1/status` is 404.
2. A person generates one random secret of 32+ characters (never in chat or git) and picks a key id.
3. A person sets on Arcade: `UGLYDEX_BRIDGE_SECRET`, `UGLYDEX_BRIDGE_KEY_ID` (optional `UGLYDEX_BRIDGE_AUDIENCE`, default `ugly-arcade`). Keep a single replica (in-memory replay cache and practice runs). Confirm `ARCADE_TEST_EXCHANGE` and test-wallet flags stay unset: `/api/test-arcade/state` must be 404.
4. Merge and deploy UglyDex. It is inert until the UglyDex variables exist. Then set `ARCADE_SERVICE_ORIGIN` (Arcade's https origin, or its private network address), `ARCADE_BRIDGE_KEY_ID`, `ARCADE_BRIDGE_SECRET` (same values as step 3), optional `ARCADE_BRIDGE_AUDIENCE`, then `ARCADE_BRIDGE_ENABLED=1` last.
5. Owner-only verification, in order: signed out, `/arcade` and `/api/arcade/status` are 404 and the header has no Arcade tab; a signed-in non-owner is 404; a wallet-only session of the owner is 404; the owner signed in with Discord sees the tab, `/admin/arcade` reports reachable, a practice spin and a practice interview work, and wrong answer, cash-out at question 5 and abandon behave as described. Run `tests/e2e/arcade-real.mjs` against a staging pair (not production data) if staging exists.
6. Health signals: `/api/arcade/status` returns `available:true, exchange:"disabled", testWallet:false`; any 502/`invalid` on practice routes means contract drift.

Known limits to accept before enabling: practice runs and the replay cache are in memory (a restart ends all runs; single replica); the Arcade summary `runs` counts reward runs only (practice is not recorded); the original Maw server was never recovered, so Maw rules (bets, 20x buy) are provisional and there is no exact server parity claim; office art provenance and licence are unverified; a synced DRIP balance is displayed only when the existing read-only sync has a `CURRENT` row (config names `DRIP_REALM_ID`, `DRIP_REALM_POINT_ID`, read via `dripConfig()`; the sync itself needs `DRIP_READ_API_KEY`, whose value I never read) and was not exercised with a real row. The Arcade wallet operation answers `available:false` and UglyDex does not call it.

## Cross-service e2e (real Arcade server, no fixtures)

```
# Arcade at the tested SHA, isolated: no DATABASE_URL, no Discord/Alchemy secrets, loopback
cd <arcade checkout> && npm ci && npm run bridge   # 103 + 32 checks
PORT=9099 UGLYDEX_BRIDGE_SECRET=<40 fake chars> UGLYDEX_BRIDGE_KEY_ID=k1 node server.js
# UglyDex against a disposable Postgres with seeded collectors/sessions
ARCADE_BRIDGE_ENABLED=1 ARCADE_SERVICE_ORIGIN=http://127.0.0.1:9099 ARCADE_BRIDGE_KEY_ID=k1 ARCADE_BRIDGE_SECRET=<same> npx next dev -p 8080
UD=http://localhost:8080 ARCADE=http://127.0.0.1:9099 ARCADE_DIR=<arcade checkout> ORIGIN=<public origin> node tests/e2e/arcade-real.mjs --timeout
```

Seeded fixtures: owner collector with an authenticated Discord identity and a `DISCORD_OAUTH` session; a member with a Discord session; the owner collector's wallet-provenance, null-provenance and expired sessions. The script needs the Arcade checkout only to sign direct requests and to read the question bank for correct answers.

## Test evidence / not tested

Practice extension: `tests/arcade-practice.test.ts` runs a real HTTP fixture service with the reference verifier and replay cache: ownership scoping, state enforcement, cash-out, replay 401, DTO stripping, stream cap by UTF-8 bytes, verifier hardening, CSRF and guard routes. Browser: played a fixture interview to the cash-out checkpoint on desktop and 390px mobile with the real office art. Superseded by the real-service e2e section below.

- `tests/arcade-bridge.test.ts` (9 tests): access matrix, config, signing, unique nonces, verifier rejections, fail-closed, allowlist, input validation. Lint, typecheck, prettier and `next build` pass. Full suite: all pass except `account-menu-stacking` (Playwright browser not installed here, fails on main too) and two load-sensitive timeouts that pass in isolation.
- Disposable preview (throwaway Postgres container, fixture collectors, fixture Arcade service running the reference verifier with a replay cache): guest and member sessions got 404 on `/arcade`, `/arcade/wallet`, `/admin/arcade`, `/api/arcade/status` and the spin POST; admin got 200. Spoofed `X-Admin`/`X-Discord-Id` headers: 404. Spin with wrong or missing Origin: 404; invalid body (`buyFrenzy`): 400; direct fixture call without token: 401. Admin practice spin rendered the real Maw art on desktop and 390px mobile; guest header has no Arcade tab.
- Still not done: revoked-identity browser test, live DRIP sync, production or staging pair. Wallet display is covered in the final validation section below.

## Real-service e2e result (UglyDex PR #128 with Arcade PR #4 at 88d45da)

`tests/e2e/arcade-real.mjs --timeout`: 258 checks pass against the real Arcade `server.js` (loopback, no database, fake secret, test economy off) and the UglyDex dev server with a disposable Postgres. Covers: access matrix (guest, member, wallet session, null-provenance session, expired, garbage, spoofed headers) on every route and page; CSRF (bad/missing Origin, non-JSON, cross-site); body bounds; practice partial, full 15-question clear with cash-out offered exactly at 5, 8, 10, 12, 13, 14, cash-out, abandon, a real 60 s timeout; duplicate start 409; continue/cash-out while a question is open 409; cross-account and cross-`sub`/`dsc` ownership 404; direct backend with no token, replay, expiry, wrong audience, `adm:false`, body-hash mismatch, reformatted body, op/path mismatch; DTO stripping and no answer before evaluation; no tokens or upstream address in any response or page source; `no-store` everywhere; Maw practice spin; summary (real backend without a database returns nulls: "No record"); wallet unavailable.

Bugs found and fixed in UglyDex by this run (the fixture had hidden both):

- The real service sends question prompts as `{en,fr,es}` objects; `practiceDto` required strings, so every practice start returned 502. Fixed (English is used); unit test added.
- UglyDex collapsed every upstream 4xx into 409, losing "run not found" (404) versus "wrong state" (409). Now 400/404/409/429 pass through.

Arcade backend bugs: none found. Observations: the summary is nulls without a database; `/internal/uglydex/v1/wallet` is available:false as documented; the Arcade bridge binds 0.0.0.0 like the legacy server (loopback only matters locally).

Browser (real backend): desktop and 390px mobile, guest 404, admin interview started, answered correctly, advanced, resumed after reload; network log shows only same-origin `/api/arcade/*` calls; page source has no token, secret or upstream address; no console errors. Flags: with `ARCADE_BRIDGE_ENABLED` unset the status route is 503 and pages show unavailable.

Compatibility: merge of `origin/main` into this branch is clean (main had no newer commits at test time). Outside Arcade files the diff touches only `layout.tsx` and `site-header.tsx` (admin-only nav tab; one extra read-only session/identity lookup per signed-in render). No Prisma schema, worker, identity, XP or package changes; no writes anywhere in the Arcade code paths.

## Final validation (UglyDex head with the wallet privacy commits, Arcade main 5c65dba)

Tested: UglyDex `feature/admin-arcade` after fast-forwarding to `1901ff5` (wallet commits `49f7cd1`, `aecda13`, `1901ff5`, authored outside this agent; reviewed, kept unchanged) against Arcade `main` at `5c65dba1879b4961fcd81e4f8941f69e9bda3d1b` (identical bridge code to PR #4 `88d45da`, plus its disabled-by-default hook).

- Arcade main: `npm run bridge` 103 + 32 pass, `npm run check` passes.
- UglyDex: prettier check, eslint (`--max-warnings=0`), `npm run typecheck`, full `npm run build` all pass; arcade vitest files (wallet 11, bridge 9, practice 13) pass.
- `tests/e2e/arcade-real.mjs --timeout`: 258 pass, 0 fail, against the real Arcade main server.
- `tests/e2e/arcade-wallet-cases.sh` (disposable Postgres, real `/arcade/wallet` page, row hashes compared before and after each view): a fresh 42.5 and a verified zero balance display with their observation date; unavailable for a stale row, a missing observation time, a null balance or UNKNOWN status, balance status UNRESOLVED or CONFLICT, identity UNRESOLVED or CONFLICT, identity without a member id, identity in another realm, balance stored under another currency or realm, withdrawn Discord tracking consent, and no row. After every case the `CharmBalance`, `DripIdentity`, `Collector` consent, `CharmRefreshRequest` and `DripSyncState` contents were unchanged: no writes, no queued refresh. The wallet code imports no HTTP client, so DRIP is never called.
- Static scan of the Arcade code paths (`src/server/arcade-*`, `src/app/arcade`, `src/app/admin/arcade`, `src/app/api/arcade`): no database write, no raw SQL, no outbound `fetch` except the bridge (fixed origin) and the browser's same-origin `/api/arcade/*` calls. There is no reward, payout, credit, exchange or wager code: the Maw spin and interview are practice only, the exchange is a disabled button, and the bridge allowlist has no balance operation. Public access: every guest, member, wallet-only, null-provenance and expired session got 404 on all pages and routes.

## Production configuration (names only; a person sets values, nothing has been changed)

Arcade service (deployment `a695944b` already runs main with the bridge not configured, so every `/internal/uglydex/*` path is 404):

| variable                  | value                                                    |
| ------------------------- | -------------------------------------------------------- |
| `UGLYDEX_BRIDGE_SECRET`   | new random string, 32+ characters, used for nothing else |
| `UGLYDEX_BRIDGE_KEY_ID`   | for example `k1` (`[A-Za-z0-9._-]{1,64}`)                |
| `UGLYDEX_BRIDGE_AUDIENCE` | leave unset (default `ugly-arcade`)                      |

Leave `ARCADE_PRODUCTION`/test economy flags as they are; `/api/test-arcade/state` must stay 404. Keep one replica.

UglyDex web service (not workers):

| variable                | value                                                                      |
| ----------------------- | -------------------------------------------------------------------------- |
| `ARCADE_SERVICE_ORIGIN` | the Arcade service https origin (or its private network origin)            |
| `ARCADE_BRIDGE_KEY_ID`  | same as Arcade `UGLYDEX_BRIDGE_KEY_ID` (`[A-Za-z0-9_-]{1,32}`, so no dots) |
| `ARCADE_BRIDGE_SECRET`  | same secret (use a Railway shared variable reference rather than copying)  |
| `ARCADE_BRIDGE_ENABLED` | `1`, set last                                                              |

Already required and unchanged: `ADMIN_OWNER_DISCORD_ID` (exactly one valid Discord id) and, for the balance display, `DRIP_REALM_ID`, `DRIP_REALM_POINT_ID`, `DRIP_READ_API_KEY`.

Order: set the Arcade variables and let it redeploy; confirm `/internal/uglydex/v1/status` is 401 without a token (configured) and the lobby, games and OAuth still work; set the UglyDex variables with `ARCADE_BRIDGE_ENABLED` last; then run the owner-only verification above. Merge UglyDex before or after setting variables; with the flag unset it is inert.

Rollback, fastest first: unset `ARCADE_BRIDGE_ENABLED` on UglyDex (the Arcade tab keeps showing only for the owner, status 503, no upstream call, the legacy site is unaffected); or unset `UGLYDEX_BRIDGE_SECRET` on Arcade (all bridge paths 404); or revert the merge. Rotate by changing secret and key id on both services together. There is no schema, data, worker or exchange state to undo; in-memory practice runs vanish on restart.

Blockers: none in code. Open items for the owner: art provenance/licence, the unrecovered original Maw server (rules provisional), a real-DB check of the summary (the local test had no Arcade database), and confirming the single-replica setting.

## InSquigniation Real Credits

The paid cabinet shares the verified owner's Arcade Wallet. A round costs
10, 25, 50 or 100 Real Credits for eight questions, with 20 seconds per
answer. Scores of 5, 6, 7 and 8 pay 0.5×, 1×, 1.5× and 2.5× the bet. Four or fewer
correct answers, or leaving a round, pay zero. A prize settles directly to the
wallet and is available through the existing Sell Credits flow. Practice is
available at `/arcade/insquigniation?practice=1`.

Keep `ARCADE_QUIZ_REAL_CREDITS_ENABLED` unset until the owner approves activation
and a separate quiz payout allocation. Set `ARCADE_QUIZ_RESERVE_CHARM` to that
approved whole-CHARM amount before setting the enable flag to `1`. The first
paid round verifies that the existing DRIP treasury can cover both allocations
and records the quiz's reserve. The entry and prize move credit and its backing
between the wallet and quiz reserve in one database transaction. The cabinet
requires enough in the quiz reserve, including the entry, to cover the maximum
payout before charging.

With `ARCADE_TREASURY_TOP_UP_ENABLED=1`, either paid game can allocate extra
backing from the bound DRIP treasury when its own reserve falls short. DRIP must
match the configured UglyBot Discord identity to the wallet's current treasury
member. Its freshly read balance must cover the combined wallet and quiz backing plus the
increase before the charge is accepted. The other game's backing is accounted
for before the additional allocation. The checking account and 1:1 exchange
continue to use the same verified DRIP treasury member and currency.

Disabling new paid rounds leaves a previously paid round available to finish.
The game makes no DRIP transfers during a round. Funding and payout behavior
can be verified with `scripts/test-arcade-ledger-db.ts` against PostgreSQL and
mocked DRIP balances before configuring an allocation.

## Holder rollout

Production defaults to the owner preview. Keep `ARCADE_HOLDERS_ENABLED` and
`CHARM_CLAIM_HOLDERS_ENABLED` unset or at `0` while previewing.

- `ARCADE_HOLDERS_ENABLED=1` on UglyDex opens the lobby and all four Practice
  cabinets to signed-in Squigs Reloaded holders. Player keys are scoped to the
  UglyDex collector. The owner keeps the original Practice history.
- `CHARM_CLAIM_HOLDERS_ENABLED=1` on both UglyBot and UglyDex opens the Claim
  Portal to the same holders. UglyBot authenticates the private request and
  uses the Discord identity signed by UglyDex. Claim execution requires the
  portal and live-claim flags already used by the preview, a Discord OAuth
  session for the connected identity, tracking consent, and existing claim
  eligibility. The Discord bot and the web portal use the same guarded ledger.
- Both holder checks use live Ethereum balances for active, wallet-signed
  addresses. A wallet link entered through support or observed in the public
  index does not prove wallet control for this rollout.
- Real Credits and the CHARM exchange have an independent holder switch.
  Reserve settings and treasury diagnostics require owner access.

To validate, use an isolated environment with a funded holder wallet, a
historical holder without a current Squig, and a signed-out session. Check nav,
direct cabinet and claim routes, Practice wallet isolation, and claim quote and
status identity. In production, keep the holder switches off until expressly
approved. For rollback, set the two UglyDex holder flags to `0`, then revoke
holder claim access on UglyBot. Leave existing owner preview and Discord claim
settings in place.

### Real Credits for holders

Configure the host-approved shared cap with `ARCADE_HOLDER_RESERVE_CHARM`.
This caps the portion of holder backing that is funded by the treasury.
Confirmed holder deposits increase both the treasury balance and the credit
liability by the same amount. Existing owner and quiz backing are included in
the treasury coverage check. Credit allocations are serialized in PostgreSQL.
Set the cap while holder Real Credits is disabled and check
`arcade.holder_reserve_readiness` in the web startup logs. A new rollout
requires `covered`.

Set `ARCADE_REAL_HOLDERS_ENABLED=1` to allow a holder with a verified Discord
session, tracking consent and a resolved DRIP account to buy Real Credits.
The existing owner-pilot, paid-quiz, exchange and treasury top-up configuration
still applies. Both exchange directions use the existing 1:1 whole-credit
rate and preserve fractional credits. The cashier opens empty holder wallets
on the first authorized purchase. Wallet settings provides a sell-only route
for an existing holder wallet when holder access is no longer available.

Only one exchange may be active against the shared treasury at a time.
A holder transfer needs both a validated provider response and matching
balance changes for automatic settlement. An uncertain transfer stays on
hold. An owner can review it through the authenticated exchange endpoint
using the holder's displayed operation reference and independently verified
DRIP transaction receipt. Keep uncertain operations on hold until resolved.
