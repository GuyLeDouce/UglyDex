# Squig Portal Hunt

Squigs are hidden behind safe portals. A trap reveals the Mysterious One (Squigs Custom #2) and ends the hunt. The Arcade owner can play Real Credits or Practice. Both modes use their
existing wallet. The Real Credits wallet can request additional verified
backing from the bound treasury before accepting a bet. Portal Hunt reads the
exact DRIP member from the Arcade Wallet’s reviewed deposit. It checks the
fresh CHARM balance against the maximum payout and existing quiz backing. No game
action transfers CHARM in DRIP. Real and Practice rounds and histories
remain separate. Practice uses the normal Practice Wallet funding flow.

## Payout and exposure

For 25 tiles, H hazards, and K successful digs, the survival probability
is C(25−H,K) / C(25,K). The base gross is the stake times the round's target
return divided by this probability. A mine settles at zero. The last safe
dig settles automatically.

Every safe space in a new round has a Squigs Reloaded token drawn from the
repository's canonical collection snapshot. The server chooses a rarity
independently for each safe space, then chooses a token uniformly within the
tier. A token may appear again. Discoveries use the Arcade Credit wallet.

| Tier      | Chance given a safe dig | Adjustment |
| --------- | ----------------------: | ---------: |
| Common    |                     55% |         −4 |
| Uncommon  |                     25% |          0 |
| Rare      |                     13% |         +5 |
| Epic      |                      6% |        +18 |
| Legendary |                      1% |        +47 |

Multiply the base gross by (500 + sum of opened adjustments) / 500. Round
down once in ledger units. Real Credits use hundredths and Practice uses
eighths. The conditional expected adjustment is zero. At each safe depth the
unrounded expected payout for one more dig, including the chance of a mine,
equals the current unrounded payout. Thus choosing when to cash out based on
rarity preserves the target before rounding. The displayed gain on a dig is
the change to the gross payout, including both survival and rarity.

The default target is 9,500 basis points. To preserve every advertised payout,
a combination is unavailable if the all-Legendary full clear exceeds the
configured cap. The default cap is 85 million Credits. At entry the server
verifies wallet capacity and secures the maximum possible award through the
existing Arcade backing. The other games and the CHARM exchange wait during
a real round. The Practice Maw wallet waits during a Practice round.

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
`minefield-v2|<round UUID>|<random 32-byte nonce in hex>|<ascending comma-separated hazard indices>|<ascending comma-separated index:tokenId:tier entries>`.
Indices are zero-based. The nonce and full board appear after settlement.
Use **Verify revealed board** to verify the hazards and Squig assignments
against the published commitment. The comparison verifies that the board
stayed consistent. The server draws hazards, tiers and tokens with
`crypto.randomInt`.

Existing rounds retain the v1 hash and the original unadjusted cashout.
Their board message is
`minefield-v1|<round UUID>|<nonce>|<ascending comma-separated hazard indices>`.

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
