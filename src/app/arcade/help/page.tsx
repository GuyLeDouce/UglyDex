import { arcadeCanUseRealCredits } from '@/server/arcade-bridge';
import Link from 'next/link';
import { arcadePlayer } from '@/server/arcade-page';

export default async function ArcadeHelpPage() {
  const access = await arcadePlayer();
  return (
    <div className="arcade-world arcade-station" data-machine="records">
      <section className="arcade-station-sign">
        <div>
          <p className="arcade-kicker">Player information</p>
          <h1>Arcade help</h1>
        </div>
      </section>
      <section className="arcade-records-terminal">
        <h2>Choose your credits</h2>
        {!access && (
          <p>
            Guest credits reset whenever you leave a machine. Only signed-in
            rounds count towards weekly prizes.
          </p>
        )}
        <p>
          Practice uses a separate balance. You start with 1,000 Practice
          Credits and it replenishes to 1,000 when the balance drops below 10.
          Practice Credits cannot be exchanged.
        </p>
        {access && arcadeCanUseRealCredits(access) && (
          <p>
            Real Credits use your Arcade wallet. You can exchange whole Credits
            and $CHARM at the <Link href="/arcade/wallet">cashier</Link>. Both
            are off-chain virtual credits with no monetary value.
          </p>
        )}
      </section>
      <section className="arcade-records-terminal">
        <h2>Play a machine</h2>
        <p>
          Select a mode on the <Link href="/arcade#machines">arcade floor</Link>
          , then choose your wager at the cabinet. Each cabinet has its rules
          and paytable. Open the sound menu above to mute the arcade or adjust
          the soundtrack volume.
        </p>
      </section>
    </div>
  );
}
