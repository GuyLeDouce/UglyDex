import './arcade.css';
import './lobby.css';
import Image from 'next/image';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { mawCharmEnabled, mawPilotView } from '@/server/arcade-maw-pilot';
import { quizCreditsReserve } from '@/server/insquigniation-credits';
import { readHigherSettings } from '@/server/arcade-higher';
import { Artwork } from '@/components/artwork';
import { squigArtwork } from '@/domain/assets';
import { readMinefieldSettings } from '@/server/arcade-minefield';
import { practiceWalletView } from '@/server/arcade-practice-ledger';

export const dynamic = 'force-dynamic';

function PlayModes({
  real,
  practice,
  paused = false,
}: {
  real: boolean;
  practice: boolean;
  paused?: boolean;
}) {
  if (paused) return <span>Entries paused</span>;
  return (
    <>
      {real && <span>Real Credits</span>}
      {practice && <span>Practice</span>}
      {!real && !practice && <span>Currently unavailable</span>}
    </>
  );
}

export default async function ArcadePage() {
  const access = await requireArcade();
  const liveEnabled = mawCharmEnabled();
  const [status, wallet, liveWallet, minefield, higher] = await Promise.all([
    arcadeConfigured() ? callArcade(access, 'status') : null,
    practiceWalletView(access).catch(() => null),
    liveEnabled ? mawPilotView(access).catch(() => null) : null,
    readMinefieldSettings().catch(() => null),
    readHigherSettings().catch(() => null),
  ]);
  const connected = !!liveWallet || status?.ok === true;

  return (
    <div className="arcade-lobby">
      <section className="lobby-marquee" aria-labelledby="lobby-title">
        <Image
          src="/arcade/lobby/arcade.webp"
          alt="Rows of colorful arcade cabinets in a neon-lit Ugly Labs arcade"
          width={1536}
          height={512}
          unoptimized
          priority
          className="lobby-marquee-art"
        />
        <div className="lobby-marquee-copy">
          <p className="lobby-eyebrow">UGLY LABS PRESENTS</p>
          <h1 id="lobby-title">
            UGLY <em>ARCADE</em>
          </h1>
          <p>Home of the Squigs Online Games</p>
          <span className="lobby-status" role="status">
            <i
              className={connected ? 'lobby-online' : 'lobby-offline'}
              aria-hidden="true"
            />
            {connected ? 'Arcade online' : 'Arcade service unavailable'}
          </span>
        </div>
      </section>

      <section
        className="lobby-wallet"
        aria-label={
          liveEnabled
            ? 'Real Credits wallet summary'
            : 'Practice wallet summary'
        }
      >
        <div>
          <p className="lobby-eyebrow">
            {liveEnabled ? 'Real Credits Wallet' : 'PRACTICE WALLET'}
          </p>
          <strong>
            {liveEnabled
              ? liveWallet
                ? (liveWallet.balanceUnits / 100).toLocaleString('en-US')
                : 'Unavailable'
              : wallet
                ? wallet.state.balance.toLocaleString('en-US')
                : 'Unavailable'}
          </strong>
          <span>
            {liveEnabled ? 'CHARM-backed credits' : 'Non-redeemable credits'}
          </span>
        </div>
        <div>
          <p className="lobby-eyebrow">MAW ARCHIVE</p>
          <strong>
            {wallet ? (wallet.state.archive?.length ?? 0) + ' / 5' : '—'}
          </strong>
          <span>Portraits recovered</span>
        </div>
        <Link
          className="lobby-wallet-link"
          href={liveEnabled ? '/arcade/wallet#charm-credits' : '/arcade/wallet'}
        >
          Open wallet <span aria-hidden="true">↗</span>
        </Link>
      </section>

      <section aria-labelledby="lobby-games">
        <div className="lobby-section-heading">
          <div>
            <p className="lobby-eyebrow">CHOOSE YOUR CABINET</p>
            <h2 id="lobby-games">The games</h2>
          </div>
          <span>
            {String(
              2 + Number(!!minefield?.enabled) + Number(!!higher?.enabled),
            ).padStart(2, '0')}{' '}
            / Available
          </span>
        </div>
        <div className="lobby-game-grid">
          <article className="lobby-game lobby-interview">
            <Link
              href="/arcade/insquigniation"
              className="lobby-game-art"
              aria-label="Open InSquigniation"
            >
              <Image
                src="/arcade/lobby/interview.webp"
                alt="InSquignito in his neon-lit interview office, surrounded by cameras and applicant files"
                width={1536}
                height={768}
                unoptimized
              />
              <span className="lobby-game-number">01 / THE INTERVIEW</span>
            </Link>
            <div className="lobby-game-copy">
              <div className="lobby-game-tags">
                <span>TRIVIA</span>
                <PlayModes
                  real={quizCreditsReserve() !== null && !!liveWallet}
                  practice={!!wallet?.enabled}
                />
              </div>
              <h3>InSquigniation</h3>
              <p>
                Sit across from InSquignito, survive the questions and try to
                leave with your dignity intact.
              </p>
              <Link className="lobby-play" href="/arcade/insquigniation">
                Enter the interview <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
          <article className="lobby-game lobby-maw">
            <Link
              href="/arcade/enter-the-maw"
              className="lobby-game-art"
              aria-label="Open Enter the Maw"
            >
              <Image
                src="/arcade/lobby/maw.webp"
                alt="The four-eyed Maw looming above the pixel-art Ugly City skyline"
                width={1536}
                height={768}
                unoptimized
              />
              <span className="lobby-game-number">02 / THE MAW MACHINE</span>
            </Link>
            <div className="lobby-game-copy">
              <div className="lobby-game-tags">
                <span>ARCADE</span>
                <PlayModes
                  real={liveEnabled && !!liveWallet}
                  practice={!!wallet?.enabled}
                />
              </div>
              <h3>Enter the Maw</h3>
              <p>
                Clear matching Squigs, ride the Maw Wild nudges and unlock
                Feeding Frenzy with three Portals.
              </p>
              <Link className="lobby-play" href="/arcade/enter-the-maw">
                Open the Maw <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
          {minefield && (
            <article className="lobby-game lobby-minefield">
              <Link
                href="/arcade/squig-portal-hunt"
                className="lobby-game-art"
                aria-label="Open Squig Portal Hunt"
              >
                <Image
                  src="/arcade/minefield/portal-hunt-collection.webp"
                  alt="Squigs Reloaded #1 and #4 peek through glowing portals as the Mysterious One watches"
                  width={1368}
                  height={684}
                  unoptimized
                />
                <span className="lobby-game-number">03 / PORTAL HUNT</span>
              </Link>
              <div className="lobby-game-copy">
                <div className="lobby-game-tags">
                  <span>Risk &amp; Reward</span>
                  <span>Portal Hunt</span>
                  <PlayModes
                    real={minefield.real && !!liveWallet}
                    practice={minefield.practice && !!wallet?.enabled}
                    paused={!minefield.enabled}
                  />
                </div>
                <h3>Squig Portal Hunt</h3>
                <p>
                  Find Squigs behind hidden portals. Cash out when you’re ready
                  or keep looking and risk meeting the Mysterious One.
                </p>
                <Link className="lobby-play" href="/arcade/squig-portal-hunt">
                  Enter Portal Hunt <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          )}
          {higher && (
            <article className="lobby-game lobby-higher">
              <Link
                href="/arcade/higher-or-uglier"
                className="lobby-game-art"
                aria-label="Open Higher or Uglier"
              >
                <Image
                  src="/arcade/higher/chamber.webp"
                  alt=""
                  width={1368}
                  height={684}
                  unoptimized
                />
                <span className="lobby-higher-specimen" aria-hidden="true">
                  <Artwork src={squigArtwork(2)} alt="" sizes="140px" />
                </span>
                <span className="lobby-higher-specimen" aria-hidden="true">
                  <Artwork src={squigArtwork(69)} alt="" sizes="140px" />
                </span>
              </Link>
              <div className="lobby-game-copy">
                <div className="lobby-game-tags">
                  <span>Card Games</span>
                  <PlayModes
                    real={higher.real && !!liveWallet}
                    practice={higher.practice && !!wallet?.enabled}
                    paused={!higher.enabled}
                  />
                </div>
                <h3>Higher or Uglier</h3>
                <p>
                  Think you know ugly? Prove it. Predict the next Squig’s Ugly
                  Points and collect your reward or risk another card.
                </p>
                <Link className="lobby-play" href="/arcade/higher-or-uglier">
                  Play Higher or Uglier <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          )}
        </div>
      </section>
    </div>
  );
}
