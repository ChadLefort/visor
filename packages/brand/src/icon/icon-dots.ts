import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { glowAt } from '../dither/glow';
import { mascotGrid, toneColor } from '../mascot';
import { MASCOT_SIZE, MASCOT_SPHERE } from '../mascot-mark';

export const ICON_DOTS = 72;

export interface IconColors {
  accent: string;
  background: string;
}

export type IconInk = { ink: string; strength: number };

const ACCENT = 'accent';

export const isAccent = ({ ink }: IconInk) => ink === ACCENT;

export const iconInks = () => {
  const mark = mascotGrid();
  const start = (ICON_DOTS - MASCOT_SIZE) / 2;

  const eye = {
    x: ICON_DOTS / 2,
    y: ICON_DOTS / 2,
    radius: MASCOT_SPHERE / 2,
    span: ICON_DOTS * 0.7,
  };

  const inkAt = (x: number, y: number): IconInk | undefined => {
    const tone = mark[y - start]?.[x - start];

    if (tone) return { ink: toneColor(tone, ACCENT), strength: 1 };

    const glow = glowAt(x, y, eye);

    return glow && { ink: glow.ink === 'accent' ? ACCENT : ONE_DARK.dim, strength: glow.strength };
  };

  return Array.from({ length: ICON_DOTS }, (_, y) =>
    Array.from({ length: ICON_DOTS }, (__, x) => inkAt(x, y)),
  );
};

export const iconDots = ({ accent, background }: IconColors) => {
  const ground: readonly number[] = channels(background);

  return iconInks().map((row) =>
    row.map((dot) => {
      if (!dot) return ground;

      const ink = channels(isAccent(dot) ? accent : dot.ink);

      return ground.map((from, channel) =>
        Math.round(from + ((ink[channel] ?? 0) - from) * dot.strength),
      );
    }),
  );
};
