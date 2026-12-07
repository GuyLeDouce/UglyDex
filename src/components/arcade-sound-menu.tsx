'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { arcadeTracks } from '@/domain/arcade-soundtrack';
import {
  soundAllowed,
  toggleSound,
  useArcadeSoundAllowed,
} from './arcade-runtime';

const volumeKey = 'ugly-arcade-music-volume';
const volumeEvent = 'ugly-arcade-music-volume-change';
const defaultVolume = 5;
let volumeOverride: number | undefined;

function readVolume() {
  try {
    if (volumeOverride !== undefined) return volumeOverride;
    const stored = localStorage.getItem(volumeKey);
    const value = stored === null ? defaultVolume : Number(stored);
    if (Number.isInteger(value) && value >= 0 && value <= 100) return value;
  } catch {}
  return volumeOverride ?? defaultVolume;
}

function setVolume(value: number) {
  volumeOverride = value;
  try {
    localStorage.setItem(volumeKey, String(value));
    volumeOverride = undefined;
  } catch {}
  window.dispatchEvent(new Event(volumeEvent));
}

function subscribeVolume(callback: () => void) {
  window.addEventListener(volumeEvent, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(volumeEvent, callback);
    window.removeEventListener('storage', callback);
  };
}

export function ArcadeSoundMenu() {
  const sound = useArcadeSoundAllowed();
  const volume = useSyncExternalStore(
    subscribeVolume,
    readVolume,
    () => defaultVolume,
  );
  const [track, setTrack] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const failures = useRef(0);
  const audio = useRef<HTMLAudioElement>(null);
  const mixer = useRef<{ context: AudioContext; gain: GainNode } | null>(null);

  const play = useCallback((activated = false) => {
    const player = audio.current;
    if (
      !player ||
      !soundAllowed() ||
      readVolume() === 0 ||
      failures.current >= arcadeTracks.length
    )
      return;
    if (activated && !mixer.current && typeof AudioContext !== 'undefined') {
      // Mobile Safari controls volume through Web Audio.
      try {
        const context = new AudioContext();
        try {
          const gain = context.createGain();
          gain.gain.value = readVolume() / 100;
          context
            .createMediaElementSource(player)
            .connect(gain)
            .connect(context.destination);
          player.volume = 1;
          mixer.current = { context, gain };
        } catch {
          void context.close().catch(() => undefined);
        }
      } catch {}
    }
    if (mixer.current) {
      if (activated && mixer.current.context.state !== 'running')
        void mixer.current.context.resume().catch(() => undefined);
    } else {
      const level = readVolume() / 100;
      player.volume = level;
      // Wait for a gesture and the mixer if native volume control is unavailable.
      if (Math.abs(player.volume - level) > 0.001) return;
    }
    if (!player.hasAttribute('src'))
      player.src = '/api/arcade/music/' + arcadeTracks[0].id;
    if (player.paused) void player.play().catch(() => undefined);
  }, []);

  useEffect(() => {
    const player = audio.current;
    if (mixer.current) mixer.current.gain.gain.value = volume / 100;
    if (sound && volume > 0) play();
    else player?.pause();
  }, [play, sound, volume]);

  useEffect(() => {
    const player = audio.current;
    const activate = () => play(true);
    window.addEventListener('click', activate);
    window.addEventListener('keydown', activate);
    return () => {
      player?.pause();
      window.removeEventListener('click', activate);
      window.removeEventListener('keydown', activate);
      if (mixer.current)
        void mixer.current.context.close().catch(() => undefined);
      mixer.current = null;
    };
  }, [play]);

  function advance(failed: boolean) {
    const player = audio.current;
    if (!player) return;
    failures.current = failed ? failures.current + 1 : 0;
    if (failures.current >= arcadeTracks.length) {
      setUnavailable(true);
      return;
    }
    const next = (track + 1) % arcadeTracks.length;
    setTrack(next);
    player.src = '/api/arcade/music/' + arcadeTracks[next].id;
    play();
  }

  function toggle() {
    toggleSound();
    if (soundAllowed()) {
      if (failures.current >= arcadeTracks.length) {
        failures.current = 0;
        setUnavailable(false);
        audio.current?.load();
      }
      play(true);
    } else {
      audio.current?.pause();
    }
  }

  return (
    <details
      className="arcade-sound-menu"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}
    >
      <summary>
        {sound ? 'Sound on' : 'Muted'} <span aria-hidden="true">▾</span>
      </summary>
      <div className="arcade-sound-panel">
        <button type="button" aria-pressed={sound} onClick={toggle}>
          {sound ? 'Mute arcade' : 'Enable sound'}
        </button>
        <label>
          <span>
            Music volume <span aria-hidden="true">{volume}%</span>
          </span>
          <input
            type="range"
            min="0"
            max="100"
            value={volume}
            aria-valuetext={volume + '%'}
            onChange={(event) => {
              setVolume(event.currentTarget.valueAsNumber);
              play(true);
            }}
          />
        </label>
        <p>
          {unavailable ? 'Soundtrack unavailable' : arcadeTracks[track].title}
        </p>
      </div>
      <audio
        ref={audio}
        preload="none"
        onEnded={() => advance(false)}
        onError={() => advance(true)}
      />
    </details>
  );
}
