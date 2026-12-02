# Feeding Frenzy, Maw archive and owner-only records

This extension is for persistent **non-redeemable practice credits only**.
It uses the existing owner authentication, database, atomic settlement,
signed practice engine and emergency disable variable. No new migrations,
DRIP mutations, public access, prize claims or bot changes are included.

- Feeding Frenzy purchase: explicit confirmation, 20 times the chosen
  practice bet (the recovered public-client default), three initial free
  spins, no immediate award. Natural portals and retriggers still work.
  The purchase and bonus state are committed once and recoverable after
  interruption. Free spins have zero additional debit.
- Rehearse Feeding Frenzy: the dedicated game link opens an unsaved
  practice cabinet with three initial free spins. The normal free-play
  endpoint is used; no persistent records, credits or archive are changed.
- Maw archive: only portraits from a server-resolved devoured reel are
  saved. Existing free-spin history restores earlier discoveries when
  an older wallet has no archive field. No ownership or NFT is granted.
- Private records: totals, bonus purchases and top ten individual
  personal practice wins, all based on the owner ledger. Manual test
  funding and isolated rehearsals are excluded. This is not a public
  player leaderboard.
- Lobby and wallet: responsive dark plum, peach and Ugly City artwork,
  with the original Maw cabinet retained.

## Rollout

Run the complete Arcade validation and review the wider UglyDex checks.
Deploy only the tested revision. The existing
`ARCADE_PERSISTENT_PRACTICE_ENABLED=1` control enables these persistent
features; setting it to 0 disables their mutations while retaining data.
No additional variable or manual migration is needed.

Validate purchases, bonus continuation after refresh, archive recovery,
personal records and unchanged real CHARM. The original game's authoritative
backend was not recovered; the recovered public defaults are not proof of
the original live rules. The separate Discord games must remain untouched.
