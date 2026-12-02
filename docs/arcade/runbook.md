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

Unset `ARCADE_BRIDGE_ENABLED` (pages degrade to unavailable) or revert the PR. No schema or data changes were made.

## Coordinated rollout plan (not started)

1. Arcade backend PR implementing contract.md merges to Arcade staging; tests pass.
2. Generate one random secret; set it on both services (user action; never in chat).
3. Merge UglyDex PR, deploy, sign in as owner, check `/admin/arcade` shows reachable, run a practice spin; verify a member account gets 404.
4. Keep admin-only. Blockers: Arcade backend missing; art licence; no real-DB visual test done yet (see PR).

## Test evidence / not tested

Practice extension: `tests/arcade-practice.test.ts` runs a real HTTP fixture service with the reference verifier and replay cache: ownership scoping, state enforcement, cash-out, replay 401, DTO stripping, stream cap by UTF-8 bytes, verifier hardening, CSRF and guard routes. Browser: played a fixture interview to the cash-out checkpoint on desktop and 390px mobile with the real office art. Not done: live test against the real Arcade backend, concurrent-answer serialization in the real service (fixture only), timer timeout path in a browser.

- `tests/arcade-bridge.test.ts` (9 tests): access matrix, config, signing, unique nonces, verifier rejections, fail-closed, allowlist, input validation. Lint, typecheck, prettier and `next build` pass. Full suite: all pass except `account-menu-stacking` (Playwright browser not installed here, fails on main too) and two load-sensitive timeouts that pass in isolation.
- Disposable preview (throwaway Postgres container, fixture collectors, fixture Arcade service running the reference verifier with a replay cache): guest and member sessions got 404 on `/arcade`, `/arcade/wallet`, `/admin/arcade`, `/api/arcade/status` and the spin POST; admin got 200. Spoofed `X-Admin`/`X-Discord-Id` headers: 404. Spin with wrong or missing Origin: 404; invalid body (`buyFrenzy`): 400; direct fixture call without token: 401. Admin practice spin rendered the real Maw art on desktop and 390px mobile; guest header has no Arcade tab.
- Not done: live cross-service test (Arcade backend not built), Arcade-side regression, route-level automated CSRF/cache tests, revoked-identity browser test, real DRIP balance display (no balance rows in fixture DB).
