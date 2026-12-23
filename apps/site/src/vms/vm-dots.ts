import { speckle } from '@visor/brand/dither/grid';

import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';
import { computerIn, ease, eyeIn, SCREEN } from '../dither/shapes';
import type { vmAt } from './vms-timeline';

const NARROW = 200;
const FACES = [0.2, 0.5, 0.86];

const cubeIn = (u: number, v: number, radius: number, made: number): Dot | undefined => {
  const across = Math.abs(u);
  const edge = Math.max(across / (radius * 0.866), (Math.abs(v) + across * 0.577) / radius);

  if (edge > 1) return undefined;

  if (speckle(u * 1.3, v * 2.1) >= made) {
    return edge > 0.95 && (u + v) % 3 === 0 ? { light: 1, ink: 'dim' } : undefined;
  }

  const turn = (Math.atan2(v, u) * 180) / Math.PI;
  const face = FACES[Math.floor(((turn + 390) % 360) / 120)] ?? 0;

  return { light: face, ink: 'hot', behind: 'hollow' };
};

interface Trip {
  from: number;
  to: number;
  y: number;
  t: number;
}

const tripIn = (
  x: number,
  y: number,
  { from, to, y: level, t }: Trip,
  way: 'there' | 'back' | undefined,
): Dot | undefined => {
  if (x < from || x > to || Math.abs(y - level) > 2) return undefined;

  if (way) {
    const moved = way === 'there' ? x - t * 46 : x + t * 46;

    if (((moved % 13) + 13) % 13 < 5) {
      return { light: 0.9, ink: way === 'there' ? 'text' : 'green' };
    }
  }

  return y === level && x % 4 === 0 ? { light: 1, ink: 'dim' } : undefined;
};

export const vmDots =
  ({ made, awake, bringing, back }: ReturnType<typeof vmAt>, t: number): Scene =>
  (columns, rows) => {
    const wide = columns >= NARROW;
    const radius = wide ? 38 : 25;
    const level = Math.round(rows / 2);
    const computer = wide ? 44 : SCREEN.across + 1;
    const cube = wide ? Math.round(columns * 0.42) : columns - 24;
    const grown = ease(awake / 0.4) * radius * 0.46;
    const way = made > 0 && made < 1 ? 'there' : bringing ? 'back' : undefined;

    const trip = {
      from: computer + SCREEN.across + 3,
      to: cube - Math.round(radius * 0.866) - 3,
      y: level,
      t,
    };

    const eye = {
      x: cube,
      y: level,
      radius: grown,
      gaze: { x: bringing || back ? -0.9 : 0.8, y: 0.1 },
      t,
    };

    const yours = { x: computer, y: level, seed: 2, written: back ? 1 : 0.6, busy: false, t };

    return (x, y) =>
      (grown > 1 ? eyeIn(x, y, eye) : undefined) ??
      cubeIn(x - cube, y - level, radius, made) ??
      computerIn(x, y, yours) ??
      tripIn(x, y, trip, way);
  };
