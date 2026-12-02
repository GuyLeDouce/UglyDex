# engine.js provenance

`engine.js` is a byte-for-byte copy of the public client file
`https://squigs-enter-the-maw.magnificentheron3.chatgpt.site/engine.js`
(fetched read-only, 5,625 bytes, 2026-12-02). It holds the symbol weights, five paylines,
paytable, cascade ladder, Maw Overload table, per-round max win constant and the `spin()` function.

Not recovered: the original server (`/api/spin`, `/api/session`, `/api/leaderboard`), which sets the
live bets, buy multiple, balances, contest rules and settles state. The wrapper in `../test-ledger.js`
is a new implementation inferred from how the public client uses those endpoints. It is not the
original server and parity is unverified. Do not use for real value without an authoritative review.

Art credit/licence note from the original `art/CREDITS.txt`: character art by Vince / Ugly Labs;
"No general-use asset licence is granted by this package." Confirm licensing before public release.
