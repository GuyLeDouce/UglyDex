import { useEffect, useRef, type CSSProperties } from 'react';

const palette = [
  '#fa3188',
  '#3c91ff',
  '#ffe049',
  '#45fc99',
  '#ad7aff',
  '#f4ebff',
];
// A normalized chamber keeps the same motion through orientation changes.
const diameter = 18;
export function Creature({ rolling }: { rolling: boolean }) {
  const glass = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const motor = useRef(0);
  useEffect(() => {
    motor.current = rolling ? performance.now() : 0;
  }, [rolling]);
  useEffect(() => {
    const eyes = face.current!;
    const bowl = glass.current!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const balls = Array.from(bowl.children, (el, i) => ({
      el: el as HTMLElement,
      x: 14 + (i % 5) * 18 + (i >= 10 ? 9 : 0),
      y: 10 + Math.floor(i / 5) * 17,
      vx: 0,
      vy: 0,
      angle: i * 51,
    }));
    let height = 62.7;
    const size = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width)
        height = (100 * entry.contentRect.height) / entry.contentRect.width;
      if (reduced.matches) start();
    });
    size.observe(bowl);
    let targetX = 0,
      targetY = 0,
      lookUntil = 0;
    function follow(event: PointerEvent) {
      const rect = eyes.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2,
        y = event.clientY - rect.top - rect.height / 2;
      const len = Math.max(rect.width * 0.45, Math.hypot(x, y));
      targetX = x / len;
      targetY = y / len;
      lookUntil = performance.now() + 1750;
    }
    function step(dt: number, active: boolean) {
      for (const b of balls) {
        b.vy += dt * (active ? 490 : 190);
        b.x += dt * b.vx;
        b.y += dt * b.vy;
        b.angle += dt * b.vx * 4;
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < balls.length; i++) {
          const a = balls[i];
          for (let j = 0; j < i; j++) {
            const b = balls[j],
              dx = b.x - a.x,
              dy = b.y - a.y;
            const d = Math.hypot(dx, dy) || 0.001;
            if (d >= diameter) continue;
            const nx = dx / d,
              ny = dy / d,
              shift = (diameter - d) / 2;
            a.x -= nx * shift;
            a.y -= ny * shift;
            b.x += nx * shift;
            b.y += ny * shift;
            const impulse =
              Math.max(0, (a.vx - b.vx) * nx + (a.vy - b.vy) * ny) *
              (active ? 0.91 : 0.61);
            a.vx -= nx * impulse;
            a.vy -= ny * impulse;
            b.vx += nx * impulse;
            b.vy += ny * impulse;
          }
          const r = diameter / 2;
          const edge =
            r + Math.max(0, Math.abs(a.y - height / 2) - height * 0.24) * 0.32;
          if (a.x < edge || a.x > 100 - edge) {
            a.x = Math.max(edge, Math.min(100 - edge, a.x));
            a.vx *= -0.76;
          }
          if (a.y < r) {
            a.y = r;
            a.vy = Math.abs(a.vy) * 0.68;
          }
          if (a.y > height - r) {
            a.y = height - r;
            a.vx *= 0.9;
            a.vy = active ? -175 - Math.random() * 80 : -Math.abs(a.vy) * 0.28;
          }
        }
      }
    }
    let frame = 0,
      last = 0,
      kick = 0,
      which = 0;
    function paint() {
      for (const b of balls)
        b.el.style.transform =
          'translate3d(' +
          ((b.x - 9) * 100) / diameter +
          '%,' +
          ((b.y - 9) * 100) / diameter +
          '%,0) rotate(' +
          b.angle +
          'deg)';
    }
    function tick(now: number) {
      const active = !!motor.current && now - motor.current < 1600;
      const dt = Math.min(0.04, (now - last) / 1000);
      if (dt >= (active ? 0.012 : 0.03)) {
        last = now;
        if (now > kick || active) {
          const b = balls[(which++ * 3) % balls.length];
          b.vy = active ? -180 : -55;
          b.vx = (Math.random() - 0.5) * (active ? 320 : 64);
          kick = now + (active ? 150 : 1500);
        }
        for (let i = 0; i < 4; i++) step(dt / 4, active);
        paint();
        const idle = now > lookUntil;
        const x = active
          ? Math.sin(now / 130)
          : idle
            ? 0.68 * Math.sin(now / 900)
            : targetX;
        const y = active
          ? 0.7
          : idle
            ? 0.32 + 0.32 * Math.cos(now / 620)
            : targetY;
        eyes.style.setProperty('--lookX', x * 41 + '%');
        eyes.style.setProperty('--lookY', y * 38 + '%');
      }
      frame = requestAnimationFrame(tick);
    }
    function start() {
      cancelAnimationFrame(frame);
      for (let i = 0; i < 90; i++) step(0.01, false);
      paint();
      if (!reduced.matches && !document.hidden)
        frame = requestAnimationFrame(tick);
    }
    start();
    document.addEventListener('visibilitychange', start);
    reduced.addEventListener('change', start);
    window.addEventListener('pointermove', follow, { passive: true });
    window.addEventListener('pointerdown', follow, { passive: true });
    return () => {
      size.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerdown', follow);
      reduced.removeEventListener('change', start);
      document.removeEventListener('visibilitychange', start);
    };
  }, []);
  return (
    <>
      <div className="mxeyes" ref={face} aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <i key={n}>
            <b />
          </i>
        ))}
      </div>
      <div className="mxglass" ref={glass} aria-hidden="true">
        {Array.from({ length: 14 }, (_, i) => (
          <i
            key={i}
            className="mxball"
            style={{ '--tone': palette[i % palette.length] } as CSSProperties}
          />
        ))}
      </div>
    </>
  );
}
