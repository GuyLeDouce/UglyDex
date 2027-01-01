import { useEffect, useRef, useState } from 'react';
export function useMachineSound(art: Record<string, string>) {
  const [muted, mute] = useState(false);
  const playing = useRef<HTMLAudioElement | null>(null);
  function stop() {
    playing.current?.pause();
    playing.current = null;
  }
  useEffect(() => {
    document.addEventListener('visibilitychange', stop);
    return () => {
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, []);
  function sound(name: string) {
    stop();
    if (muted || !art[name]) return;
    const audio = new Audio(art[name]);
    audio.volume = 0.68;
    playing.current = audio;
    void audio.play().catch(() => {
      /* Audio is optional on restricted browsers. */
    });
  }
  return {
    sound,
    stop,
    muted,
    toggle() {
      stop();
      mute(!muted);
    },
  };
}

export function Portal({ gold }: { gold: boolean }) {
  return (
    <div
      className={'mxportal ' + (gold ? 'solar' : 'storm')}
      aria-hidden="true"
    >
      <div className="mxhalo" />
      <svg viewBox="-300 -300 600 600">
        {gold ? (
          <g className="mxgold">
            {Array.from({ length: 32 }, (_, i) => (
              <path
                key={i}
                transform={'rotate(' + i * 11.25 + ')'}
                d={
                  i % 2
                    ? 'M-5 -158 L0 -215 L5 -158 Z'
                    : 'M-9 -162 L0 -275 L9 -162 L0 -139 Z'
                }
              />
            ))}
          </g>
        ) : (
          <g className="mxbolts">
            {Array.from({ length: 12 }, (_, i) => (
              <path
                key={i}
                transform={'rotate(' + i * 30 + ')'}
                style={{ animationDelay: -i * 0.19 + 's' }}
                d={
                  i % 2
                    ? 'M0 -94 L-18 -119 L9 -123 L-26 -163 L-15 -168 L-50 -251'
                    : 'M-6 -73 L19 -126 L4 -121 L38 -149 L8 -186 L23 -192 L-17 -276 M13 -180 L-17 -201 L-7 -215'
                }
              />
            ))}
          </g>
        )}
        <circle
          r="153"
          fill="none"
          stroke="currentColor"
          strokeDasharray="48 7 3 7"
          strokeWidth="2"
        />
      </svg>
      {gold && (
        <div className="mxshower">
          {Array.from({ length: 32 }, (_, i) => (
            <i
              key={i}
              style={{
                left: ((i * 37) % 100) + '%',
                animationDelay: -(i * 0.71) + 's',
                animationDuration: 2.1 + (i % 6) * 0.32 + 's',
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
