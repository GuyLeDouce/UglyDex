import './lobby.css';
import Image from 'next/image';
import Link from 'next/link';
import { arcadePlayer } from '@/server/arcade-page';
import { mawPilotView } from '@/server/arcade-maw-pilot';
import { quizCreditsReserve } from '@/server/insquigniation-credits';
import { readHigherSettings } from '@/server/arcade-higher';
import { readMinefieldSettings } from '@/server/arcade-minefield';
import { persistentPracticeEnabled } from '@/server/arcade-practice-bank';
import { ArcadeCreditReading } from '@/components/arcade-runtime';
import { practiceWalletView } from '@/server/arcade-practice-ledger';

const machines = [
  {
    path: 'insquigniation',
    theme: 'broadcast',
    name: 'InSquigniation',
    type: 'Trivia',
    image: '/arcade/lobby/interview.webp',
    description:
      'Survive InSquignito’s questions and keep what’s left of your dignity.',
  },
  {
    path: 'enter-the-maw',
    theme: 'maw',
    name: 'Enter the Maw',
    type: 'Slots',
    image: '/arcade/maw/reactor/lobby.webp',
    description: 'Spin for cascades, Maw Wilds and a shot at Feeding Frenzy.',
  },
  {
    path: 'squig-portal-hunt',
    theme: 'portal',
    name: 'Squig Portal Hunt',
    type: 'Risk & reward',
    image: '/arcade/minefield/portal-hunt-collection.webp',
    description:
      'Find Squigs in unstable portals. Cash out before the Mysterious One finds you.',
  },
  {
    path: 'higher-or-uglier',
    theme: 'specimen',
    name: 'Higher or Uglier',
    type: 'Card game',
    image: '/arcade/higher/chamber.webp',
    description:
      'Call the next specimen’s Ugly Points. Collect your reward or go for another.',
  },
] as const;

export default async function ArcadePage() {
  const access = await arcadePlayer();
  const [wallet, minefield, higher, practiceWallet] = await Promise.all([
    access ? mawPilotView(access).catch(() => null) : null,
    readMinefieldSettings().catch(() => null),
    readHigherSettings().catch(() => null),
    access ? practiceWalletView(access).catch(() => null) : null,
  ]);
  const practice = !access || persistentPracticeEnabled();
  const availability = {
    insquigniation: {
      real: !!wallet && quizCreditsReserve() !== null,
      practice,
    },
    'enter-the-maw': { real: !!wallet, practice },
    'squig-portal-hunt': {
      real: !!wallet && minefield?.enabled && minefield.real,
      practice: practice && minefield?.enabled && minefield.practice,
    },
    'higher-or-uglier': {
      real: !!wallet && higher?.enabled && higher.real,
      practice: practice && higher?.enabled && higher.practice,
    },
  };

  return (
    <div className="arcade-lobby">
      <ArcadeCreditReading
        mode={wallet ? 'real' : 'practice'}
        balance={
          wallet
            ? wallet.balanceUnits / 100
            : practiceWallet?.enabled
              ? practiceWallet.state.balance
              : null
        }
      />
      <section className="arcade-entrance" aria-labelledby="lobby-title">
        <div className="arcade-entrance-copy">
          <p className="arcade-kicker">Ugly Labs presents</p>
          <h1 id="lobby-title">
            Ugly <em>Arcade</em>
          </h1>
          <p>Ugly City · Below street level</p>
          <a className="arcade-entrance-button" href="#machines">
            Enter the arcade <span aria-hidden="true">↓</span>
          </a>
        </div>
        <span className="arcade-warning-sign" aria-hidden="true">
          CAUTION
          <br />
          PORTAL LEAK
        </span>
      </section>
      <section
        className="arcade-floor"
        id="machines"
        aria-labelledby="floor-title"
      >
        <h2 id="floor-title">Choose your machine</h2>
        <div className="arcade-machine-row">
          {machines.map((machine) => {
            const modes = availability[machine.path];
            const href = '/arcade/' + machine.path;
            return (
              <article
                key={machine.path}
                className="arcade-floor-machine"
                data-machine={machine.theme}
                aria-labelledby={machine.path}
              >
                <div className="arcade-cabinet-marquee">
                  <p>{machine.type}</p>
                  <h3 id={machine.path}>{machine.name}</h3>
                </div>
                <div className="arcade-cabinet-screen" aria-hidden="true">
                  <Image
                    src={machine.image}
                    alt=""
                    fill
                    sizes="(max-width: 500px) 85vw, (max-width: 850px) 42vw, 22vw"
                  />
                  {machine.theme === 'specimen' && (
                    <div className="arcade-floor-specimens">
                      <Image
                        src="/arcade/higher/specimen-2.webp"
                        alt=""
                        width={128}
                        height={128}
                      />
                      <span className="arcade-floor-unknown">?</span>
                    </div>
                  )}
                </div>
                <div className="arcade-cabinet-controls">
                  <p>{machine.description}</p>
                  <div className="arcade-floor-modes">
                    {modes.practice && (
                      <Link
                        href={href + '?practice=1'}
                        prefetch={false}
                        aria-label={
                          'Play ' +
                          machine.name +
                          (access ? ' in Practice' : ' as guest')
                        }
                      >
                        {access ? 'Practice' : 'Play free'}
                      </Link>
                    )}
                    {modes.real && (
                      <Link
                        href={href}
                        prefetch={false}
                        aria-label={
                          'Play ' + machine.name + ' with Real Credits'
                        }
                      >
                        Real Credits
                      </Link>
                    )}
                    {!modes.practice && !modes.real && (
                      <Link href={href} prefetch={false}>
                        Machine status
                      </Link>
                    )}
                  </div>
                </div>
                <div className="arcade-cabinet-base" aria-hidden="true">
                  <i />
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
