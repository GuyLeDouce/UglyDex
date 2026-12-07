# Shared Arcade Practice Credits

Practice uses one persistent, non-redeemable wallet per authorized player across
InSquigniation, Enter the Maw, Squig Portal Hunt, and Higher or Uglier. The
wallet starts with 1,000 Practice Credits. When the balance falls below 10, it
returns to 1,000 as soon as the current round or Maw free-spin sequence settles.
A balance of exactly 10 remains playable. Practice never changes the Real Credits
wallet or the CHARM treasury.

The Ugly Arcade remains administrator-only. The production web service needs
`ARCADE_PERSISTENT_PRACTICE_ENABLED=1` and the normal GitHub-to-Railway migration
pipeline must apply the Arcade Practice Quiz migration.

## Verification

Open each cabinet in both modes as an administrator and check its wager controls,
rules, and paytable. In Practice, confirm that a settled wager changes the same
balance in the next cabinet. The disposable PostgreSQL test covers the reset
threshold, recovery, concurrent operations, and wallet isolation. Practice
activity is available in the Arcade Wallet.

Setting `ARCADE_PERSISTENT_PRACTICE_ENABLED=0` disables persistent Practice
mutations while preserving the stored balance and activity.
