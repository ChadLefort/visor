import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { rgbaPng } from '../image.node';
import { eyeAt } from './eye';
import type { Gaze } from './eye';
import { glowAt } from './glow';
import { litInk } from './grid';

interface Scene {
  columns: number;
  rows: number;
  eye: { x: number; y: number; radius: number; gaze: Gaze };
}

const PAGE = channels(ONE_DARK.bg);

const COLORS = {
  accent: channels(ONE_DARK.accent),
  dim: channels(ONE_DARK.dim),
  shell: channels(ONE_DARK.text),
  hollow: PAGE,
  shade: PAGE.map((channel) => Math.round(channel * 0.55)),
};

export const sentinelPng = ({ columns, rows, eye }: Scene) => {
  const span = Math.max(columns * 0.6, rows);
  const stride = columns * 4 + 1;
  const pixels = Buffer.alloc(stride * rows);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const [u, v] = [(x + 0.5 - eye.x) / eye.radius, (y + 0.5 - eye.y) / eye.radius];
      const ink = litInk(eyeAt(u, v, eye.gaze, 1), x, y);
      const glow = ink ? undefined : glowAt(x, y, { ...eye, span });

      if (ink) pixels.set([...COLORS[ink], 255], y * stride + 1 + x * 4);
      else if (glow) {
        pixels.set([...COLORS[glow.ink], Math.round(glow.strength * 255)], y * stride + 1 + x * 4);
      }
    }
  }

  return rgbaPng(columns, rows, pixels);
};
