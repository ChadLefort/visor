import { eyeAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';
import { clamp, speckle } from '@visor/brand/dither/grid';

import type { Dot } from './dither';

export const ease = (value: number) => {
  const share = clamp(value);

  return share * share * (3 - 2 * share);
};

export const blend = (from: number, to: number, share: number) => from + (to - from) * share;

interface Eye {
  x: number;
  y: number;
  radius: number;
  gaze: Gaze;
  t: number;
}

export const eyeIn = (x: number, y: number, eye: Eye) =>
  eyeAt(
    (x + 0.5 - eye.x) / eye.radius,
    (y + 0.5 - eye.y) / eye.radius,
    eye.gaze,
    eye.t,
    eye.radius,
  );

export const SCREEN = { across: 22, up: 13, down: 16 };

const LINES = 7;

interface Computer {
  x: number;
  y: number;
  seed: number;
  written: number;
  busy: boolean;
  t: number;
}

const written = (u: number, v: number, { seed, written: share, busy, t }: Computer): Dot => {
  const line = Math.floor((v + 11) / 3);
  const reached = clamp(share * LINES - line);
  const end = -16 + (8 + speckle(line + seed, seed * 3.7) * 23) * reached;
  const typing = busy && line === Math.min(LINES - 1, Math.floor(share * LINES));

  if ((v + 11) % 3 === 0 && line >= 0 && line < LINES && u >= -16) {
    if (reached > 0 && u < end) return { light: 1, ink: line % 3 === 1 ? 'text' : 'hot' };

    if (typing && u < end + 3 && Math.floor(t * 5) % 2 === 0) return { light: 1, ink: 'text' };
  }

  return { light: 0.03, ink: 'hot', behind: 'shade' };
};

export const computerIn = (x: number, y: number, computer: Computer): Dot | undefined => {
  const [u, v] = [Math.round(x - computer.x), Math.round(y - computer.y)];
  const across = Math.abs(u);

  if (across > SCREEN.across || v < -SCREEN.up || v > SCREEN.down) return undefined;

  if (v > 13) return across < 10 ? { light: 0.7, ink: 'shell', behind: 'hollow' } : undefined;

  if (v > 11) return across < 3 ? { light: 0.4, ink: 'shell', behind: 'hollow' } : undefined;

  if (across > 19 || v < -SCREEN.up + 2 || v > 9) {
    return { light: 0.75 - u / 60 - v / 40, ink: 'shell', behind: 'hollow' };
  }

  return written(u, v, computer);
};
