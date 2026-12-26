import { glanceAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';
import { MASCOT_REACH, SCAN, SCAN_MS } from '@visor/brand/intro';

export type GazeAt = (t: number) => Gaze;

const TURN = [0, 0.08, 0.16, 0.24, 0.32];
const STEPS = 4;

export const glancing: GazeAt = (t) => {
  const glances = TURN.map((ago) => glanceAt(Math.max(0, t - ago)));

  const mean = (axis: 'x' | 'y') => {
    const sum = glances.reduce((total, glance) => total + glance[axis], 0);

    return Math.round((sum / glances.length) * STEPS) / STEPS;
  };

  return { x: mean('x'), y: mean('y') };
};

export const scanning: GazeAt = (t) => {
  const step = Math.floor((((t * 1000) % SCAN_MS) / SCAN_MS) * SCAN.length);

  return { x: (SCAN[step] ?? 0) / MASCOT_REACH, y: 0 };
};
