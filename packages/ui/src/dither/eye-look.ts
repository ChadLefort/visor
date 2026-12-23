import type { Gaze } from '@visor/brand/dither/eye';
import { MASCOT_REACH } from '@visor/brand/intro';

export const eyeLook = () => {
  let at: readonly [x: number, y: number] = [0, 0];

  return {
    look: (x: number, y: number) => {
      at = [x, y];
    },
    looking: () => at[0],
    gaze: (): Gaze | undefined =>
      at[0] || at[1] ? { x: at[0] / MASCOT_REACH, y: at[1] / MASCOT_REACH } : undefined,
  };
};

export type EyeLook = ReturnType<typeof eyeLook>;
