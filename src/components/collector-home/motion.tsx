'use client';

import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export const MotionPaused = createContext(false);
export function Showcase({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    function sync() {
      setPaused(preference.matches);
    }
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    const node = root.current;
    if (!node || paused) return;
    let frame = 0;
    function reset() {
      cancelAnimationFrame(frame);
      node
        ?.querySelector<HTMLElement>('.hq-vault')
        ?.removeAttribute('data-tilt');
    }
    function move(e: PointerEvent) {
      const x = e.clientX,
        y = e.clientY;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const vault = node?.querySelector<HTMLElement>('.hq-vault');
        if (!vault) return;
        const r = vault.getBoundingClientRect();
        const dx = (x - r.left) / r.width - 0.5,
          dy = (y - r.top) / r.height - 0.5;
        if (Math.abs(dx) > 0.68 || Math.abs(dy) > 0.67) {
          vault.removeAttribute('data-tilt');
          return;
        }
        vault.dataset.tilt = 'on';
        vault.style.setProperty('--pitch', -dy * 23 + 'deg');
        vault.style.setProperty('--yaw', dx * 28 + 'deg');
        vault.style.setProperty(
          '--shine',
          50 + dx * 85 + '% ' + (50 + dy * 85) + '%',
        );
      });
    }
    function release(e: PointerEvent) {
      if (e.pointerType !== 'mouse') reset();
    }
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerdown', move);
    node.addEventListener('pointerleave', reset);
    node.addEventListener('pointercancel', reset);
    node.addEventListener('pointerup', release);
    return () => {
      reset();
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerdown', move);
      node.removeEventListener('pointerleave', reset);
      node.removeEventListener('pointercancel', reset);
      node.removeEventListener('pointerup', release);
    };
  }, [paused]);
  return (
    <div
      ref={root}
      role={className ? undefined : 'region'}
      aria-label={className ? undefined : 'Collector headquarters'}
      className={
        (className === 'ug-guest' ? 'field-hero-art ' : 'collector-hq ') +
        'ug-preview ug-show ' +
        className
      }
      data-paused={paused}
    >
      <button className="ug-motion" onClick={() => setPaused(!paused)}>
        {paused ? '▶ Play effects' : 'Ⅱ Pause effects'}
      </button>
      <MotionPaused.Provider value={paused}>{children}</MotionPaused.Provider>
    </div>
  );
}
