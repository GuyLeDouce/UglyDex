'use client';

import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from 'react';

export type CreditMode = 'real' | 'practice';
export type Reading = { mode: CreditMode; balance: number | null };
export const Counter = createContext<Dispatch<
  SetStateAction<Reading | null>
> | null>(null);

export function ArcadeCreditReading({ mode, balance }: Reading) {
  const setReading = useContext(Counter);
  useEffect(() => {
    const reading = { mode, balance };
    setReading?.(reading);
    return () =>
      setReading?.((current) => (current === reading ? null : current));
  }, [setReading, mode, balance]);
  return null;
}

const soundEvent = 'ugly-arcade-sound-change';
let soundOverride: boolean | undefined;

export function soundAllowed() {
  try {
    return soundOverride ?? localStorage.getItem('ugly-arcade-sound') === 'on';
  } catch {
    return soundOverride ?? false;
  }
}
function subscribeSound(callback: () => void) {
  window.addEventListener(soundEvent, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(soundEvent, callback);
    window.removeEventListener('storage', callback);
  };
}
export function useArcadeSoundAllowed() {
  return useSyncExternalStore(subscribeSound, soundAllowed, () => false);
}
export function toggleSound() {
  soundOverride = !soundAllowed();
  try {
    localStorage.setItem('ugly-arcade-sound', soundOverride ? 'on' : 'off');
    soundOverride = undefined;
  } catch {}
  window.dispatchEvent(new Event(soundEvent));
}
