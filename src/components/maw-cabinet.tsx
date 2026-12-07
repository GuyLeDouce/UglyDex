'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArcadeCreditReading,
  soundAllowed,
  useArcadeSoundAllowed,
} from './arcade-runtime';
import type { MawPilotSnapshot } from '@/domain/arcade-maw-pilot';

type PracticeSnapshot = { balance: number; revision: number; free: number };

type MawWindow = Window & {
  UglyDexMawMount?: (host: HTMLDivElement, persistent: boolean) => () => void;
  UglyDexMawMountCabinet?: (
    host: HTMLDivElement,
    pilot?: MawPilotSnapshot,
    presentation?: {
      practice?: PracticeSnapshot;
      onBalance: (balance: number) => void;
      soundAllowed: () => boolean;
    },
  ) => () => void;
};

export function MawCabinet({
  pilot,
  practice,
}: {
  pilot?: MawPilotSnapshot;
  practice?: PracticeSnapshot;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [balance, setBalance] = useState(
    pilot ? pilot.balanceUnits / 100 : (practice?.balance ?? null),
  );
  const legacy = !!practice?.free;
  const allowSound = useArcadeSoundAllowed();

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
        if (legacy && browser.UglyDexMawMount) {
          unmount = browser.UglyDexMawMount(target, true);
          return;
        }
        if (!browser.UglyDexMawMountCabinet)
          throw Error('Maw client unavailable');
        unmount = browser.UglyDexMawMountCabinet(target, pilot, {
          practice,
          soundAllowed,
          onBalance: setBalance,
        });
      } catch {
        setFailed(true);
      }
    };
    if (legacy ? browser.UglyDexMawMount : browser.UglyDexMawMountCabinet) {
      start();
    } else {
      script.src = legacy ? '/arcade/maw/client.js' : '/arcade/maw/cabinet.js';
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
  }, [legacy, pilot, practice]);
  return (
    <>
      <ArcadeCreditReading
        mode={pilot ? 'real' : 'practice'}
        balance={balance}
      />
      {legacy && (
        <p role="status">
          Finish your saved bonus here, then reload to return to the Maw
          reactor.
        </p>
      )}
      {failed && (
        <p role="alert">Enter the Maw could not load. Reload to try again.</p>
      )}
      <div
        ref={host}
        data-arcade-muted={!allowSound}
        aria-label={
          pilot
            ? 'Enter the Maw Real Credits cabinet'
            : 'Enter the Maw practice cabinet'
        }
      />
    </>
  );
}
