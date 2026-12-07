# Higher or Uglier

## Admin testing

Open the Higher or Uglier cabinet from the Arcade lobby on the verified
administrator account. Practice opens first. Use the existing Arcade Wallet
to fund Practice if needed. Select Real Credits explicitly for a controlled
test. The cabinet uses the regular bound Real Credits wallet and checks its
maximum possible payout before taking the entry. Pick a small entry, predict
once, then collect or check the outcome. Compare the resulting Credit balance
with Wallet activity. A second tab or a refresh should resume the same card
commitment.

Under Arcade administration, Higher or Uglier settings show the deck
fingerprint, source revision, population, exclusion count, Ugly Point
distribution, opening quotes, recent activity, and unconfirmed operations.
Pause either mode or all new entries without blocking settlement of a saved
round. Settings apply to new rounds. A starting payout cap of 5,000 Credits
is conservative shared-wallet backing, with a 95% target and a 20-prediction
limit. Admins can adjust these before testing.

## Deck and math

The canonical, release-pinned catalog comes from the existing UglyDex Squigs
Reloaded snapshot. Cards need a known token, matching artwork path, valid
points and rarity, and coherent Legendary metadata. If a Legendary snapshot
has no official species, the cabinet omits the species. The deck digest
includes official traits and is recorded once for each distinct version.
An active round reads its saved deck and terms after a deployment.

The server sorts cards by points, counts the entire tied group, and uses
a cryptographically uniform index into the remaining cards. Subsequent
cards can repeat after an intervening different score. Opening cards are
uniformly drawn from those with both score directions and at least one
permitted payout. Extreme scores encountered during play auto-settle.

For an allowed direction with N winning candidates and T eligible cards,
the exact unrounded award is the prior theoretical amount multiplied by
T/N. The initial theoretical amount is entry × target return. The server
uses integer fractions throughout and rounds down only when quoting a
payable amount in ledger units. The quoted whole-round gross is the
actual amount paid if collected. A successful path can return less
than its entry.

The unrounded payout is a martingale after a successful first reveal under
every offered direction. On any branch the expected continuation is
N/T × gross × T/N. Because the round length is bounded and any forced stop
pays its current value, adaptive direction selection and stopping do not
increase the target before rounding. Rounding down adds a small reduction.
Disallowed predictions are removed before a client can choose. If neither
choice is payable, the round settles at its earned value. The wager backs
the full configured cap and does not rely on a player's eventual choices.

## Persistence and recovery

A SHA-256 commitment binds the round UUID, deck digest, prediction index,
visible card, sealed card and random 32-byte nonce. Each prediction
discloses its original nonce and allows the player to compare the result
with the previously published hash. This verifies commitment consistency.
Random selection itself occurs on the server.

The existing wallet locks guard entry, moves and settlement. A round UUID
is idempotent for entry and each prediction is tied to its saved step.
Practice and Real transactions are separated. Other games and exchanges
cannot use the same wallet while a round is active. The game never requests
a provider transfer. Round rows retain probability counts, cards, proofs,
entry, award and timing for reconciliation.

Completed rounds and encounter data can support later opt-in Arcade
achievements and leaderboards. Potential category metrics include correct
streak, multiplier, prediction accuracy with a minimum attempt threshold,
and unique specimens. Separate modes. Use a game-specific prefix if adding
achievements such as Legendary Encounter or Certified Ugly because those
names can overlap existing Squigs collection progression. This release
only records private Arcade encounters and stats.
