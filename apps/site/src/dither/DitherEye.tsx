import './dither.css';

import { glanceAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';
import { useEffect, useRef } from 'react';

import { FRAME } from '../motion/useClock';
import { useStill } from '../motion/useStill';
import { eyeOn } from './eye-on';
import { onTheme } from './keep-painted';

const STILL_FOR = 3000;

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
  const still = useStill();

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    const target: Gaze = { x: gaze?.x ?? 0, y: gaze?.y ?? 0 };
    const look: Gaze = { ...target };
    const paint = eyeOn(canvas, cells);
    let last = 0;
    let moved = 0;
    let frame = 0;

    const draw = (t: number) =>
      paint(look, t, scanned && t > 0 ? ((t * 0.16) % 1.4) * cells : undefined);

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

    const stopTheme = onTheme(() => draw(0));

    draw(0);
    observer.observe(canvas);

    if (!gaze && !still) addEventListener('pointermove', watch, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stopTheme();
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
