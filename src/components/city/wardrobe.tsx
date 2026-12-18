'use client';
import { useEffect, useRef, useState } from 'react';
const styles = [
  ['sky', 'Midnight skyline', 'Available'],
  ['lab', 'Plasma lab', 'Earn an achievement'],
  ['vault', 'Gilded vault', 'Complete a holding set'],
  ['neon', 'After hours', 'Discover 100 Squigs'],
];
export function Wardrobe({
  account,
  access,
}: {
  account: string;
  access: boolean[];
}) {
  const node = useRef<HTMLDetailsElement>(null);
  const [choice, choose] = useState('sky');
  const key = 'ugly-city-hq-' + account;
  useEffect(() => {
    try {
      const value = localStorage.getItem(key);
      if (value && styles.some(([id], i) => id === value && access[i])) {
        const frame = requestAnimationFrame(() => choose(value));
        return () => cancelAnimationFrame(frame);
      }
    } catch {}
  }, [key, access]);
  useEffect(() => {
    const hq = node.current?.closest('.ug-show') as HTMLElement | null;
    if (hq) hq.dataset.theme = choice;
    return () => {
      if (hq) delete hq.dataset.theme;
    };
  }, [choice]);
  return (
    <details id="wardrobe" ref={node} className="uc-gear">
      <summary>Customise headquarters</summary>
      <p>Choose your backdrop, portal and display lighting on this device.</p>
      <div>
        {styles.map(([id, name, rule], i) => (
          <button
            type="button"
            key={id}
            aria-pressed={id === choice}
            disabled={!access[i]}
            data-theme={id}
            onClick={() => {
              choose(id);
              try {
                localStorage.setItem(key, id);
              } catch {}
            }}
          >
            {name}
            <small>
              {access[i] ? (id === choice ? 'Equipped' : 'Equip') : rule}
            </small>
          </button>
        ))}
      </div>
    </details>
  );
}
