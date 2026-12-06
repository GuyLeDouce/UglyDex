'use client';

import { useEffect, useRef, useState } from 'react';

type MawMode = 'nudge' | 'cascade';

type MawWindow = Window & {
  UglyDexMawNudgeMount?: (host: HTMLDivElement, mode: MawMode) => () => void;
};

export function MawNudgePreview({ mode }: { mode: MawMode }) {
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
        if (!browser.UglyDexMawNudgeMount)
          throw Error('Maw client unavailable');
        unmount = browser.UglyDexMawNudgeMount(target, mode);
      } catch {
        setFailed(true);
      }
    };
    if (browser.UglyDexMawNudgeMount) {
      start();
    } else {
      script.src = '/arcade/maw/nudge-preview.js';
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
  }, [mode]);
  const name = mode === 'cascade' ? 'Maw Cascade' : 'Maw Nudge';
  return (
    <>
      {failed && (
        <p role="alert">{name} could not load. Reload to try again.</p>
      )}
      <div ref={host} aria-label={name + ' practice cabinet'} />
    </>
  );
}
