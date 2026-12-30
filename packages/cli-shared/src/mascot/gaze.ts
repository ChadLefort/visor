import { glanceAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';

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
