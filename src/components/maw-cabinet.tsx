'use client';

import { useEffect, useRef, useState } from 'react';

type MawWindow = Window & {
  UglyDexMawMountCabinet?: (host: HTMLDivElement) => () => void;
};

export function MawCabinet() {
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
        unmount = browser.UglyDexMawMountCabinet(target);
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
  }, []);
  return (
    <>
      {failed && (
        <p role="alert">Enter the Maw could not load. Reload to try again.</p>
      )}
      <div ref={host} aria-label="Enter the Maw practice cabinet" />
    </>
  );
}
