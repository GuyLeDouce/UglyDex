'use client';

import { useEffect, useRef, useState } from 'react';
import type { MawPilotSnapshot } from '@/domain/arcade-maw-pilot';

type MawWindow = Window & {
  UglyDexMawMountCabinet?: (
    host: HTMLDivElement,
    pilot?: MawPilotSnapshot,
  ) => () => void;
};

export function MawCabinet({ pilot }: { pilot?: MawPilotSnapshot }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    const target = host.current;
    const browser = window as MawWindow;
    let disposed = false;
    let unmount: (() => void) | undefined;
    const script = document.createElement('script');
    const start = () => {
      if (disposed) return;
      try {
        if (!browser.UglyDexMawMountCabinet)
          throw Error('Maw client unavailable');
        unmount = browser.UglyDexMawMountCabinet(target, pilot);
      } catch {
        setFailed(true);
      }
    };
    if (browser.UglyDexMawMountCabinet) {
      start();
    } else {
      script.src = '/arcade/maw/cabinet.js';
      script.async = true;
      script.onload = start;
      script.onerror = () => {
        if (!disposed) setFailed(true);
      };
      document.head.appendChild(script);
    }
    return () => {
      disposed = true;
      script.onload = null;
      script.onerror = null;
      script.remove();
      unmount?.();
    };
  }, [pilot]);
  return (
    <>
      {failed && (
        <p role="alert">Enter the Maw could not load. Reload to try again.</p>
      )}
      <div
        ref={host}
        aria-label={
          pilot
            ? 'Enter the Maw Real Credits cabinet'
            : 'Enter the Maw practice cabinet'
        }
      />
    </>
  );
}
