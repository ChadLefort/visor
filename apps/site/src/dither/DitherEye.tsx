import './dither.css';

import { useEffect, useRef } from 'react';

import { useReducedMotion } from '../motion/useClock';
import { readColors } from './colors';
import type { Color } from './colors';
import { dither } from './dither';
import type { Inks } from './dither';
import { eyeAt, glanceAt } from './eye';
import type { Gaze } from './eye';

const FRAME = 1000 / 30;
const STILL_FOR = 3000;

const brightness = ([red, green, blue]: Color) => red + green + blue;

const inksOf = (element: Element): Inks => {
  const color = readColors(element);
  const text = color('--text');
  const page = color('--bg-solid');
  const [shell, dark] = brightness(text) > brightness(page) ? [text, page] : [page, text];
  const hollow = shell === text ? page : color('--dim');

  return {
    shell,
    accent: color('--accent'),
    hollow,
    shade: [dark[0] * 0.55, dark[1] * 0.55, dark[2] * 0.55],
  };
};

export const DitherEye = ({
  className = '',
  cells,
  gaze,
  scanned = false,
}: {
  className?: string;
  cells: number;
  gaze?: Gaze;
  scanned?: boolean;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    const target: Gaze = { x: gaze?.x ?? 0, y: gaze?.y ?? 0 };
    const look: Gaze = { ...target };
    const radius = cells * 0.49;
    let last = 0;
    let moved = 0;
    let frame = 0;

    const draw = (t: number) => {
      const scan = ((t * 0.16) % 1.4) * cells;

      dither(canvas, inksOf(canvas), (x, y) => {
        const u = (x + 0.5 - cells / 2) / radius;
        const v = (y + 0.5 - cells / 2) / radius;

        if (scanned && t > 0 && Math.abs(y - scan) < 1.2 && Math.hypot(u, v) < 0.99) {
          return { light: 0.75, ink: 'accent' };
        }

        return eyeAt(u, v, look, t);
      });
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);

      if (now - last < FRAME) return;

      last = now;

      if (!gaze && now - moved > STILL_FOR) Object.assign(target, glanceAt(now / 1000));

      look.x += (target.x - look.x) * 0.12;
      look.y += (target.y - look.y) * 0.12;
      draw(now / 1000);
    };

    const watch = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = event.clientX - (box.left + box.width / 2);
      const y = event.clientY - (box.top + box.height / 2);
      const far = Math.max(box.width * 0.4, Math.hypot(x, y));

      moved = performance.now();
      target.x = x / far;
      target.y = y / far;
    };

    const observer = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);

      if (entries.at(-1)?.isIntersecting && !still) frame = requestAnimationFrame(tick);
    });

    draw(0);
    observer.observe(canvas);

    if (!gaze && !still) addEventListener('pointermove', watch, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      removeEventListener('pointermove', watch);
    };
  }, [cells, gaze, scanned, still]);

  return (
    <canvas
      ref={ref}
      className={`dither-eye ${className}`}
      width={cells}
      height={cells}
      aria-hidden="true"
    />
  );
};
