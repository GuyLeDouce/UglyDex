# Malformed Minefield

The Arcade owner can play Real Credits or Practice. Both modes use their
existing wallet. The Real Credits wallet can request additional verified
backing from the bound UglyBot treasury before accepting a bet. No game
action transfers CHARM in DRIP. Real and Practice rounds and histories
remain separate. Practice uses the normal Practice Wallet funding flow.

## Payout and exposure

For 25 tiles, H hazards, and K successful digs, the survival probability
is C(25−H,K) / C(25,K). A cashout grosses the stake times the round's
target return divided by this probability. Multiply by the target once,
then round down in ledger units. Real Credits use hundredths and Practice
uses eighths. Actual returns are a little lower after rounding. Net
subtracts the original entry. Hitting a hazard settles at zero.

The house default is 9,500 basis points. The last safe dig settles
automatically. To preserve every advertised payout, a combination is
unavailable when its full-clear payout exceeds the configured cap.
The default cap is 85 million Credits. For example, 100 Credits with
10 hazards is unavailable. Before accepting a real bet, the server verifies
wallet capacity and secures the full possible payout using the same
Arcade backing. The other games and the CHARM exchange wait during a real
round. The Practice Maw wallet waits during a Practice round.

The owner controls availability, amounts, hazards, entry and payout caps,
the daily entry limit per mode, and target return at
`/admin/arcade/minefield`. Pausing entries does not close or change an
existing round. The daily cap uses UTC. New reward terms apply to future
rounds. Unexpected action errors appear in the admin view alongside active
rounds and recent settled results. Refresh before retrying an uncertain
action. In-progress rounds are durable and can be resumed after a restart.

## Board commitment

The server picks hazard positions by a partial Fisher–Yates shuffle using
`crypto.randomInt`, independently of player and wallet properties. Before
any dig, it publishes SHA-256 of the UTF-8 string
`minefield-v1|<round UUID>|<random 32-byte nonce in hex>|<ascending comma-separated zero-based indices>`.
The nonce and board appear only after settlement. Use **Verify revealed
board** to check that the reveal matches the previously shown commitment.
The comparison proves consistency of the published board, while uniformity
comes from the server's random selection.

The records retain entry units, status, hazard count, safe count, payout,
mode, timestamps, the committed board and the saved return setting.
They support later achievements using finished real or practice rounds as
specified by each award. Proposed criteria are First Dig (first completed
round), Buried Ugly (first safe dig), Clean Getaway (first cashout),
Certified Excavator (25 completed rounds), Maw Survivor (10 safe digs in
one round), Deep Dig (full clear), and Archaeologically Questionable
(100 safe digs). These definitions award nothing in the current release.

## Verification

The math suite compares the binomial odds against the probability of each
successive safe draw. It validates all hazard settings in both ledger
scales and runs 150,000 seeded boards per difficulty and depth (one and
three digs). The PostgreSQL fixture exercises both ledgers, treasury
shortfalls, duplicate actions, owner isolation, an automatically settled
full clear, changed settings, loss and cashout. The browser fixture
exercises mobile and desktop controls, audio toggles, commitment
verification and reconnect after an uncertain cashout without resending.
