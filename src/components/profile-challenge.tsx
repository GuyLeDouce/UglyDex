'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Artwork } from './artwork';
import type { profileChoices } from '@/domain/profile-challenge';

export function ProfileChallenge({
  choices,
  url,
  name,
}: {
  choices: ReturnType<typeof profileChoices>;
  url: string;
  name: string;
}) {
  const [pick, setPick] = useState<number | null>(null);
  const winner = choices.reduce((best, c) =>
    c.points > best.points ? c : best,
  );
  const correct = winner.tokenId === pick;
  return (
    <section id="challenge" className="ex-duel" aria-labelledby="duel-heading">
      <div>
        <p className="eyebrow">UGLY ARCADE · COLLECTOR CHALLENGE</p>
        <h2 id="duel-heading">Who’s the ugliest?</h2>
        <div role="status">
          {pick === null ? (
            <p>
              Pick the Squig with the most Ugly Points. One guess, just for fun.
            </p>
          ) : (
            <p>
              <strong>{correct ? 'Nailed it!' : 'Fooled you!'}</strong> #
              {winner.tokenId} wins with {winner.points} Ugly Points.
            </p>
          )}
        </div>
        {pick !== null && (
          <div className="ex-result">
            <Link
              className="button primary"
              href="/arcade/higher-or-uglier?practice=1"
            >
              Play Higher or Uglier →
            </Link>
            <a
              target="_blank"
              rel="noopener noreferrer"
              href={
                'https://twitter.com/intent/tweet?' +
                new URLSearchParams({
                  text:
                    (correct
                      ? 'I picked the ugliest Squig in '
                      : 'I got fooled by ') +
                    name +
                    '’s lineup. Can you spot the winner?',
                  url: url + '#challenge',
                })
              }
            >
              Challenge friends on X ↗
            </a>
          </div>
        )}
      </div>
      <div className="ex-picks">
        {choices.map((c) => (
          <div key={c.tokenId}>
            <button
              type="button"
              disabled={pick !== null}
              data-win={pick !== null && c === winner}
              data-picked={pick === c.tokenId}
              onClick={() => setPick(c.tokenId)}
            >
              <Artwork
                src={c.image}
                alt={'Squig #' + c.tokenId}
                sizes="(max-width:700px) 28vw, 190px"
              />
              <span>
                {pick === null
                  ? '#' + c.tokenId
                  : (c === winner ? '★ ' : '') + c.points + ' pts'}
              </span>
            </button>
            {pick !== null && (
              <Link href={'/squig/' + c.tokenId}>#{c.tokenId} ↗</Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
