'use client';

import { useRef, useState } from 'react';
import { CollectionGrid } from '@/components/collection';
import type { SquigCardData } from '@/server/collections';

export function Carousel({
  cards,
  favorites,
  simulation = false,
}: {
  cards: SquigCardData[];
  favorites: number[];
  simulation?: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const blockClick = useRef(false);
  const active = ((turn % 6) + 6) % 6;
  const move = (steps: number) => setTurn((t) => t + steps);
  if (!cards.length) return null;
  return (
    <div
      className="ug-wheel"
      role="region"
      aria-roledescription="carousel"
      aria-label="Squig cards"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          move(e.key === 'ArrowRight' ? 1 : -1);
        }
      }}
    >
      <div
        className="ug-stage"
        onPointerDown={(e) => {
          blockClick.current = false;
          start.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerCancel={() => {
          start.current = null;
        }}
        onPointerUp={(e) => {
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
        {Array.from({ length: 6 }, (_, i) => {
          const card = cards[i % cards.length];
          const offset = (i - active + 6) % 6;
          const step = offset > 3 ? offset - 6 : offset;
          return (
            <div className="ug-slot" data-step={step} key={i}>
              <div inert={simulation || step !== 0}>
                <CollectionGrid
                  items={[card]}
                  controls={false}
                  favorites={favorites}
                  editableFavorites={!simulation}
                />
              </div>
              {step !== 0 && step !== 3 && (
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
      <div className="ug-turn">
        <button
          type="button"
          aria-label="Previous favourite"
          onClick={() => move(-1)}
        >
          ←
        </button>
        <span aria-live="polite" aria-atomic="true">
          Squig #{cards[active % cards.length].tokenId} · {active + 1} / 6
        </span>
        <button
          type="button"
          aria-label="Next favourite"
          onClick={() => move(1)}
        >
          →
        </button>
      </div>
    </div>
  );
}
