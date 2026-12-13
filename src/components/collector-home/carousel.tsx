'use client';

import { MotionPaused } from './motion';
import { useContext, useEffect, useRef, useState } from 'react';
import { CollectionGrid } from '@/components/collection';
import type { SquigCardData } from '@/server/collections';

export function Carousel({
  cards,
  favorites,
  editable = false,
  simulation = false,
}: {
  cards: SquigCardData[];
  favorites: number[];
  editable?: boolean;
  simulation?: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const blockClick = useRef(false);
  const count = cards.length;
  const active = count ? ((turn % count) + count) % count : 0;
  const move = (steps: number) => setTurn((t) => t + steps);
  const paused = useContext(MotionPaused);
  const wheel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = wheel.current;
    if (!node || paused || count < 2) return;
    let visible = false,
      down = false;
    let timer: number | undefined;
    function stop() {
      window.clearTimeout(timer);
    }
    function schedule() {
      stop();
      if (
        !visible ||
        document.hidden ||
        down ||
        node?.matches(':focus-visible') ||
        node?.querySelector(':focus-visible')
      )
        return;
      timer = window.setTimeout(() => {
        setTurn((t) => t + 1);
        schedule();
      }, 6000);
    }
    function press() {
      down = true;
      stop();
    }
    function release() {
      if (down) {
        down = false;
        schedule();
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    observer.observe(node);
    node.addEventListener('pointerdown', press);
    node.addEventListener('pointermove', schedule);
    node.addEventListener('focusin', schedule);
    node.addEventListener('focusout', schedule);
    node.addEventListener('keydown', schedule);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      observer.disconnect();
      stop();
      node.removeEventListener('pointerdown', press);
      node.removeEventListener('pointermove', schedule);
      node.removeEventListener('focusin', schedule);
      node.removeEventListener('focusout', schedule);
      node.removeEventListener('keydown', schedule);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [count, paused]);
  if (!cards.length) return null;
  return (
    <div
      className="ug-wheel"
      ref={wheel}
      data-count={count}
      role="region"
      aria-roledescription={count > 1 ? 'carousel' : undefined}
      aria-label="Squig cards"
      tabIndex={count > 1 ? 0 : undefined}
      onKeyDown={(e) => {
        if (count > 1 && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
          e.preventDefault();
          move(e.key === 'ArrowRight' ? 1 : -1);
        }
      }}
    >
      <div
        className="ug-stage"
        onPointerMove={(e) => {
          if (count !== 1 || paused) return;
          const card = e.currentTarget.querySelector<HTMLElement>('.ug-slot');
          if (!card) return;
          const rect = card.getBoundingClientRect();
          const x = Math.min(
            1,
            Math.max(0, (e.clientX - rect.left) / rect.width),
          );
          const y = Math.min(
            1,
            Math.max(0, (e.clientY - rect.top) / rect.height),
          );
          card.style.setProperty('--pitch', (0.5 - y) * 20 + 'deg');
          card.style.setProperty('--yaw', (x - 0.5) * 28 + 'deg');
          card.style.setProperty('--shine', x * 100 + '% ' + y * 100 + '%');
          card.dataset.lit = 'true';
        }}
        onPointerLeave={(e) =>
          e.currentTarget.querySelector('.ug-slot')?.removeAttribute('data-lit')
        }
        onPointerDown={(e) => {
          blockClick.current = false;
          start.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerCancel={(e) => {
          e.currentTarget
            .querySelector('.ug-slot')
            ?.removeAttribute('data-lit');
          start.current = null;
        }}
        onPointerUp={(e) => {
          if (count === 1) {
            if (e.pointerType !== 'mouse')
              e.currentTarget
                .querySelector('.ug-slot')
                ?.removeAttribute('data-lit');
            return;
          }
          const from = start.current;
          start.current = null;
          if (!from) return;
          const dx = e.clientX - from.x;
          if (
            Math.abs(dx) > 35 &&
            Math.abs(dx) > Math.abs(e.clientY - from.y)
          ) {
            blockClick.current = true;
            move(dx < 0 ? 1 : -1);
          }
        }}
        onDragStart={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (blockClick.current && e.detail) {
            e.preventDefault();
            e.stopPropagation();
            blockClick.current = false;
          }
        }}
      >
        {cards.map((card, i) => {
          const offset = (i - active + count) % count;
          const step = offset > count / 2 ? offset - count : offset;
          const angle = ((i - turn) * 360) / count;
          return (
            <div
              className="ug-slot"
              data-step={step}
              data-side={i === 0 ? 'left' : 'right'}
              key={card.tokenId}
              style={
                count > 2
                  ? {
                      transform:
                        'translateZ(calc(-1 * var(--radius))) rotateY(' +
                        angle +
                        'deg) translateZ(var(--radius)) rotateY(' +
                        -angle +
                        'deg) rotateY(' +
                        -Math.sin((step * 2 * Math.PI) / count) * 30 +
                        'deg)',
                    }
                  : undefined
              }
            >
              <div inert={simulation || step !== 0}>
                <CollectionGrid
                  items={[card]}
                  controls={false}
                  favorites={favorites}
                  editableFavorites={editable && !simulation}
                />
              </div>
              {step !== 0 && (count === 2 || step !== count / 2) && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={'Bring Squig #' + card.tokenId + ' forward'}
                  onClick={() => move(step)}
                />
              )}
            </div>
          );
        })}
      </div>
      {count > 1 && (
        <div className="ug-turn">
          <button
            type="button"
            aria-label="Previous Squig"
            onClick={() => move(-1)}
          >
            ←
          </button>
          <span aria-live={paused ? 'polite' : 'off'} aria-atomic="true">
            Squig #{cards[active].tokenId} · {active + 1} / {count}
          </span>
          <button type="button" aria-label="Next Squig" onClick={() => move(1)}>
            →
          </button>
        </div>
      )}
    </div>
  );
}
