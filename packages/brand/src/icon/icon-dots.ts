import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { glowAt } from '../dither/glow';
import { inkColors, mascotGrid } from '../mascot';
import { MASCOT_SIZE, MASCOT_SPHERE } from '../mascot-mark';

export const ICON_DOTS = 72;

export interface IconColors {
  accent: string;
  background: string;
}

export const iconDots = ({ accent, background }: IconColors) => {
  const mark = inkColors(mascotGrid(), accent);
  const start = (ICON_DOTS - MASCOT_SIZE) / 2;
  const ground = channels(background);
  const inks = { accent: channels(accent), dim: channels(ONE_DARK.dim) };

  const eye = {
    x: ICON_DOTS / 2,
    y: ICON_DOTS / 2,
    radius: MASCOT_SPHERE / 2,
    span: ICON_DOTS * 0.7,
  };

  const around = (x: number, y: number) => {
    const glow = glowAt(x, y, eye);

    if (!glow) return ground;

    return ground.map((from, channel) =>
      Math.round(from + ((inks[glow.ink][channel] ?? 0) - from) * glow.strength),
    );
  };

  return Array.from({ length: ICON_DOTS }, (_, y) =>
    Array.from(
      { length: ICON_DOTS },
      (__, x): readonly number[] => mark[y - start]?.[x - start] ?? around(x, y),
    ),
  );
};
