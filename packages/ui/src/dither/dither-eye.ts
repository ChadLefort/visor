import { glanceAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';

import { onThemePainted } from '../themes/cache';
import { eyeOn } from './eye-on';

// oxlint-disable-next-line visor/comments -- browsers hand out frames a little early or late
// A little under 1/30 s, so a frame that comes a hair early on a 60 Hz screen still counts.
export const FRAME = 30;

const STILL_FOR = 3000;

type DitherEyeOptions = { cells: number; told?: () => Gaze | undefined; scanned?: boolean };

export const ditherEye = (
  canvas: HTMLCanvasElement,
  { cells, told, scanned = false }: DitherEyeOptions,
) => {
  const target: Gaze = { x: 0, y: 0 };
  const look: Gaze = { ...target };
  let paint = eyeOn(canvas, cells);
  let moved = 0;
  let following = false;

  const draw = (t: number) =>
    paint(look, t, scanned && t > 0 ? ((t * 0.16) % 1.4) * cells : undefined);

  const aim = (now: number) => {
    const gaze = told?.();

    if (gaze) {
      Object.assign(target, gaze);
      moved = now;
    } else if (following) Object.assign(target, { x: 0, y: 0 });
    else if (now - moved > STILL_FOR) Object.assign(target, glanceAt(now / 1000));

    following = Boolean(gaze);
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

  const wake = () => {
    let last = 0;
    let frame = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);

      if (now - last < FRAME) return;

      last = now;
      aim(now);
      look.x += (target.x - look.x) * 0.12;
      look.y += (target.y - look.y) * 0.12;
      draw(now / 1000);
    };

    frame = requestAnimationFrame(tick);
    addEventListener('pointermove', watch, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('pointermove', watch);
      draw(0);
    };
  };

  const stop = onThemePainted(() => {
    paint = eyeOn(canvas, cells);
    draw(0);
  });

  draw(0);

  return { wake, stop };
};
