# Arcade tab runbook

## Behavior

- Tab, `/arcade/*`, `/admin/arcade` and `/api/arcade/*` exist only for the single configured admin owner signed in with Discord OAuth (`adminActor()` plus the collector's authenticated Discord identity), re-checked on every render and request. Everyone else, including members, guests, wallet-only and work-invite sessions, gets 404.
- No public flag. The bridge is off unless all `ARCADE_*` variables (see contract.md) are set; unset means the pages show "unavailable" and no call is made.
- Responses are `private, no-store`; pages are dynamic; no data is prefetched or cached. POST routes require the canonical Origin, JSON content type and a non-cross-site Fetch-Metadata value, and share the DB-backed rate limit (120/min per collector).
- Wallet page shows the already-synced DRIP `CharmBalance` row read-only (only if current), else "unavailable". Exchange is a disabled button; no exchange endpoint exists. UglyDex writes nothing upstream and touches no identity, import, XP or achievement code.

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

- `tests/arcade-bridge.test.ts` (9 tests): access matrix, config, signing, unique nonces, verifier rejections, fail-closed, allowlist, input validation. Lint, typecheck, prettier and `next build` pass. Full suite: all pass except `account-menu-stacking` (Playwright browser not installed here, fails on main too) and two load-sensitive timeouts that pass in isolation.
- Disposable preview (throwaway Postgres container, fixture collectors, fixture Arcade service running the reference verifier with a replay cache): guest and member sessions got 404 on `/arcade`, `/arcade/wallet`, `/admin/arcade`, `/api/arcade/status` and the spin POST; admin got 200. Spoofed `X-Admin`/`X-Discord-Id` headers: 404. Spin with wrong or missing Origin: 404; invalid body (`buyFrenzy`): 400; direct fixture call without token: 401. Admin practice spin rendered the real Maw art on desktop and 390px mobile; guest header has no Arcade tab.
- Not done: live cross-service test (Arcade backend not built), Arcade-side regression, route-level automated CSRF/cache tests, revoked-identity browser test, real DRIP balance display (no balance rows in fixture DB).
