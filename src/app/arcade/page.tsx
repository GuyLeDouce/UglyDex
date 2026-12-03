import './arcade.css';
import './lobby.css';
import Image from 'next/image';
import Link from 'next/link';
import { requireArcade } from '@/server/arcade-page';
import { arcadeConfigured, callArcade } from '@/server/arcade-bridge';
import { practiceWalletView } from '@/server/arcade-practice-ledger';

export const dynamic = 'force-dynamic';

export default async function ArcadePage() {
  const access = await requireArcade();
  const [status, wallet] = await Promise.all([
    arcadeConfigured() ? callArcade(access, 'status') : null,
    practiceWalletView(access).catch(() => null),
  ]);
  const connected = status?.ok === true;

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

      <section className="lobby-wallet" aria-label="Practice wallet summary">
        <div>
          <p className="lobby-eyebrow">PRACTICE WALLET</p>
          <strong>
            {wallet
              ? wallet.state.balance.toLocaleString('en-US')
              : 'Unavailable'}
          </strong>
          <span>Non-redeemable credits</span>
        </div>
        <div>
          <p className="lobby-eyebrow">MAW ARCHIVE</p>
          <strong>
            {wallet ? (wallet.state.archive?.length ?? 0) + ' / 5' : '—'}
          </strong>
          <span>Portraits recovered</span>
        </div>
        <Link className="lobby-wallet-link" href="/arcade/wallet">
          Open wallet <span aria-hidden="true">↗</span>
        </Link>
      </section>

      <section aria-labelledby="lobby-games">
        <div className="lobby-section-heading">
          <div>
            <p className="lobby-eyebrow">CHOOSE YOUR CABINET</p>
            <h2 id="lobby-games">The games</h2>
          </div>
          <span>02 / Available</span>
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
                <span>FREE PRACTICE</span>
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
                <span>PRACTICE ONLY</span>
              </div>
              <h3>Enter the Maw</h3>
              <p>
                Descend beneath Ugly City. Discover portals, mutation wilds
                and recovered portraits in non-redeemable practice mode.
              </p>
              <Link className="lobby-play" href="/arcade/enter-the-maw">
                Open the Maw <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
        </div>
      </section>
      <p className="lobby-footnote">
        Owner preview · Real CHARM is read-only. Practice scores and credits
        have no value and cannot be redeemed.
      </p>
    </div>
  );
}
