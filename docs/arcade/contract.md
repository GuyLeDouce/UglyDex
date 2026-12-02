# UglyDex ↔ Arcade service contract, v1

Status: UglyDex side implemented (draft PR). Arcade side (`GuyLeDouce/TheGauntletOnline`) **not implemented**: the agent that produced this change could read that repository but not push to it (GitHub credential mint returned 403). The backend work is specified below.

## Transport

- UglyDex server calls a single fixed origin `ARCADE_SERVICE_ORIGIN` (https; `http` only for localhost outside production). No browser traffic reaches the service through UglyDex except via two explicit UglyDex API routes. No redirects, no cookies, no forwarded client headers, 5 s timeout, 256 KiB response cap, JSON only.
- Method/path allowlist (`src/domain/arcade-contract.ts`):

| Op                    | Method | Path                                                                                                            |
| --------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| status                | GET    | `/internal/uglydex/v1/status`                                                                                   |
| insquigniationSummary | GET    | `/internal/uglydex/v1/insquigniation/summary`                                                                   |
| mawPracticeSpin       | POST   | `/internal/uglydex/v1/maw/practice/spin`                                                                        |
| walletStatus          | GET    | `/internal/uglydex/v1/wallet` (Arcade answers `{available:false}` until reviewed; UglyDex does not call it yet) |

There is no exchange, grant, credit or balance-mutation operation, by design.

## Request authentication

Header `Authorization: UglyDex-Bridge v1.<payload>.<sig>`; `payload` = base64url JSON claims, `sig` = base64url HMAC-SHA256 over `"v1." + payload` with the shared bridge secret.

Claims: `v`=1, `iss`="uglydex", `aud` (default `ugly-arcade`), `kid`, `sub` (collector UUID), `dsc` (authenticated admin Discord id, server-derived), `adm`=true, `iat`, `exp` (≤ 60 s after `iat`; UglyDex uses 30 s), `jti` (32 hex, unique), `op`, `m`, `p`, `bh` (sha256 hex of the exact body, empty string for GET).

Arcade MUST: verify signature in constant time, `iss/aud/kid/v`, `m`+`p` equal the actual request, `bh` equals the body hash, `exp` not past, `iat` not future (5 s skew), and **reject any repeated `jti` until `exp`** (replay store; in-memory is acceptable for one instance, shared store for several). Reject on any failure with 401 and a generic body. Never accept the token from query strings. Answer `404` for every `/internal/uglydex/*` path when the secret is unset (default off). Reference verifier: `verifyArcadeToken` in `src/domain/arcade-contract.ts`.

Identity authority: `sub`/`dsc` come only from the verified token. Arcade must not trust any header or body identity. Practice spin bodies carry no identity.

## Variables (names only; never put values in git or chat)

UglyDex service: `ARCADE_BRIDGE_ENABLED=1`, `ARCADE_SERVICE_ORIGIN`, `ARCADE_BRIDGE_KEY_ID`, `ARCADE_BRIDGE_SECRET` (≥ 32 chars, random, used for nothing else), optional `ARCADE_BRIDGE_AUDIENCE`.
Arcade service: `UGLYDEX_BRIDGE_SECRET` (same value), `UGLYDEX_BRIDGE_KEY_ID`, `UGLYDEX_BRIDGE_AUDIENCE` (default `ugly-arcade`). Rotate by issuing a new `kid`; Arcade may accept two `kid`s during rotation.

## Arcade backend work specification

1. New module (e.g. `server/arcade/uglydex-bridge.js`) mounted at `/internal/uglydex/v1/*`, no CORS headers, `Cache-Control: no-store`, reusing `verifyArcadeToken` logic and a `jti` replay cache.
2. `status`: `{contract:1, service:"ugly-arcade", practice:true, exchange:"disabled", testWallet:false}`.
3. `insquigniation/summary`: read-only from the existing leaderboard/runs tables keyed by `dsc` (Discord id). Return `{runs, bestScore, rank}` as integers or null. No writes, no schema changes, no new rewards, no raw Discord ids in the response.
4. `maw/practice/spin`: call existing `practiceSpin(body)` (`server/arcade/practice.js`) with body `{bet, portalOnly?, state?, practice:true}`; return its packet. Keep zero persistence, no balance.
5. Existing public routes (`/api/*`, `/games/*`, `/api/arcade/*`, OAuth `/?discord=`) unchanged; add regression tests that every `/internal/uglydex/*` call without a valid token is 401/404 and that replay, wrong audience, wrong path, body-hash mismatch and expiry fail.
6. Live redeemable wagering, CHARM exchange and balance mutation stay out of scope until separate technical and compliance verification.

## v1 extension: native InSquigniation practice

Backward compatible: same signing, same claims, four added allowlist entries. Responses follow the legacy `/api/run/{active,start,choice,advance}` shapes (`run`, `question`, `feedback`, `final`, `nextAction`, `cashoutAvailable`, `endCopy`) with **no payout**; legacy extras (`payout`, wallet fields, `mode`) may be present and are dropped by UglyDex's DTO whitelist (`practiceDto`).

Arcade must: authorize every call by verified `sub`+`dsc` only and scope run ownership to that pair (never a browser `clientId`); never accept identity, score, mode or wallet from the body; reuse the verified original question bank, 60 s timers, tier plan, dignity, roast/explanation feedback, and checkpoints; never include `correctOptionId` in a question and reveal it only in `feedback` after evaluation; enforce question/advance/cashout state server-side and serialize duplicate or concurrent answers per run (409 on contention); keep practice runs in isolated bounded non-value storage (temporary memory, or a dedicated additive table only after an approved design), with no reward, cooldown, leaderboard or payout writes. Scores are non-redeemable practice scores.

UglyDex validation of what it forwards: `parsePracticeStart/Choice/Advance` (exact keys, UUID `runId`, bounded ids). UglyDex rejects service output that fails `practiceDto` (502). Executable fixture of this contract: `tests/fixtures/arcade-fixture.ts` (run as a preview service with `npx tsx tests/fixtures/arcade-fixture-cli.ts`, `ARCADE_BRIDGE_SECRET` set).

## Verifier requirements (hardened reference)

Reject: non-object/null claims; non-string `op`/`sub`/`dsc`/`jti`/`bh`; `op` not an own allowlist key, or whose method/path differ from the claimed and actual request; non-UUID `sub` (8-4-4-4-12 hex); non-integer `iat`/`exp`; `exp <= iat`; TTL over 60 s; future `iat` beyond 5 s; expired tokens.
