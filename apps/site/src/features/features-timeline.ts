import { FEATURES } from './feature-list';

const OPENING = 1.4;
const EACH = 2.8;

export const FEATURES_LOOP = OPENING + EACH * FEATURES.length;
export const FEATURES_REST = OPENING + EACH - 0.1;

export interface Moment {
  from: number;
  to: number;
  elapsed: number;
}

export const momentAt = (t: number): Moment => {
  if (t < OPENING) return { from: FEATURES.length - 1, to: -1, elapsed: t };

  const to = Math.min(FEATURES.length - 1, Math.floor((t - OPENING) / EACH));

  return { from: to - 1, to, elapsed: t - OPENING - to * EACH };
};
