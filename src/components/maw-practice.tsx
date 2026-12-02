'use client';

import { useEffect, useRef, useState } from 'react';

type MawWindow = Window & {
  UglyDexMawMount?: (
    host: HTMLDivElement,
    persistent?: boolean,
    rehearsal?: boolean,
  ) => () => void;
};

/** Mount the original Arcade presentation, isolated from the UglyDex shell. */
export function MawPractice({
  available,
  persistent = false,
  rehearsal = false,
}: {
  available: boolean;
  persistent?: boolean;
  rehearsal?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!available || !host.current) return;
    const target = host.current;
    const browser = window as MawWindow;
    let disposed = false;
    let unmount: (() => void) | undefined;
    const script = document.createElement('script');
    const start = () => {
      if (disposed) return;
      try {
        if (!browser.UglyDexMawMount) throw Error('Maw client unavailable');
        unmount = browser.UglyDexMawMount(target, persistent, rehearsal);
      } catch {
        setFailed(true);
      }
    };
    if (browser.UglyDexMawMount) {
      start();
    } else {
      script.src = '/arcade/maw/client.js';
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
  }, [available, persistent, rehearsal]);

  if (!available)
    return (
      <section className="panel" role="status">
        The Arcade service is unavailable. Practice is disabled.
      </section>
    );
  return (
    <>
      {failed && (
        <p role="alert">
          The original Maw interface could not load. Reload to try again.
        </p>
      )}
      <div ref={host} aria-label="Enter The Maw practice cabinet" />
    </>
  );
}
