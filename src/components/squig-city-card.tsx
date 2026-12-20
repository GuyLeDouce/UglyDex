'use client';

import Script from 'next/script';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import styles from './squig-city-card.module.css';

type Fighter = {
  type: string;
  accent: string;
  hp: number;
  moves: [string, number, number, string][];
  special: string;
  effect?: string;
  ability: string;
};
type Traits = [string, string][];
declare global {
  interface Window {
    uglyCityPortrait: (
      canvas: HTMLCanvasElement,
      token: number,
      og: boolean,
      traits: Traits,
    ) => Fighter;
  }
}

function PixelFace({
  token,
  og,
  traits,
}: {
  token: number;
  og: boolean;
  traits: Traits;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [fighter, setFighter] = useState<Fighter | null>(null);
  const [error, setError] = useState(false);
  function draw() {
    if (!ref.current) return;
    try {
      setFighter(window.uglyCityPortrait(ref.current, token, og, traits));
    } catch {
      setError(true);
    }
  }
  return (
    <div
      className={styles.face}
      style={{ '--tone': fighter?.accent } as CSSProperties}
    >
      <Script
        src="/city-portrait.js"
        onReady={draw}
        onError={() => setError(true)}
      />
      <div className={styles.header}>
        <b>UGLY CITY</b>
        <span>#{token}</span>
      </div>
      <div className={styles.stage}>
        <canvas
          width={96}
          height={96}
          ref={ref}
          role="img"
          aria-label={'Pixel Squig #' + token}
        />
      </div>
      {fighter ? (
        <>
          <div className={styles.type}>
            <strong>{fighter.type}</strong>
            <b>{fighter.hp} HP</b>
          </div>
          <div className={styles.label}>Starting moves</div>
          <ul className={styles.moves}>
            {fighter.moves.map(([name, , cost, effect]) => (
              <li key={name}>
                <strong>{name}</strong>
                <span>{cost ? cost + ' EP' : 'Free'}</span>
                <small>{effect}</small>
              </li>
            ))}
          </ul>
          <div className={styles.footer}>
            <div>
              <small>{fighter.effect ? 'Legend move' : 'Ugly move'}</small>
              <b>{fighter.special}</b>
              {fighter.effect && <small>{fighter.effect}</small>}
            </div>
            <div>
              <small>City ability</small>
              <b>{fighter.ability}</b>
            </div>
          </div>
        </>
      ) : (
        <p role="status">
          {error
            ? 'Pixel card unavailable. Try switching cards again.'
            : 'Loading pixel card…'}
        </p>
      )}
    </div>
  );
}

export function SquigCityCard({
  token,
  og,
  traits,
  owned,
  children,
}: {
  token: number;
  og: boolean;
  traits: Traits;
  owned: boolean;
  children: ReactNode;
}) {
  const [pixel, setPixel] = useState(false);
  return (
    <figure className={'specimen-art ' + styles.shell}>
      <div role="group" aria-label="Card view" className={styles.switcher}>
        <button
          type="button"
          aria-pressed={!pixel}
          onClick={() => setPixel(false)}
        >
          Original
        </button>
        <button
          type="button"
          aria-pressed={pixel}
          onClick={() => setPixel(true)}
        >
          Ugly City
        </button>
      </div>
      <div hidden={pixel}>{children}</div>
      {pixel && <PixelFace token={token} og={og} traits={traits} />}
      {owned && (
        <a
          className={'button primary ' + styles.play}
          href={'https://play.uglydex.com/#squig=' + token}
        >
          Play as this Squig
        </a>
      )}
      <figcaption className="specimen-caption">
        {pixel
          ? 'Ugly City · Base stats · Original traits'
          : 'Original · Squigs Reloaded · Ugly Labs'}
      </figcaption>
    </figure>
  );
}
