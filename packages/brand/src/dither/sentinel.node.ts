import { channels } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

import { rgbaPng } from '../image.node';
import { eyeAt } from './eye';
import type { Gaze } from './eye';
import { glowAt } from './glow';
import { litInk } from './grid';
import { sentinelInks } from './inks';
import { spreadAt } from './spread';

interface Scene {
  columns: number;
  rows: number;
  eye: { x: number; y: number; radius: number; gaze: Gaze };
  palette: Palette;
  dark?: { until: number; color: string };
}

const FADE = 20;

export const sentinelUrl = ({ columns, rows, eye, palette, dark }: Scene) => {
  const inks = sentinelInks({
    page: channels(palette.bg),
    text: channels(palette.text),
    dim: channels(palette.dim),
    accent: channels(palette.accent),
  });

  const span = Math.max(columns * 0.6, rows);
  const stride = columns * 4 + 1;
  const pixels = Buffer.alloc(stride * rows);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const [u, v] = [(x + 0.5 - eye.x) / eye.radius, (y + 0.5 - eye.y) / eye.radius];
      const ink = litInk(eyeAt(u, v, eye.gaze, 1), x, y);
      const covered = dark && (dark.until - x) / FADE + 0.5 > spreadAt(x, y);
      const glow = ink || covered ? undefined : glowAt(x, y, { ...eye, span });

      if (covered) pixels.set([...channels(dark.color), 255], y * stride + 1 + x * 4);
      else if (ink) pixels.set([...inks[ink], 255], y * stride + 1 + x * 4);
      else if (glow) {
        pixels.set([...inks[glow.ink], Math.round(glow.strength * 255)], y * stride + 1 + x * 4);
      }
    }
  }

  return `data:image/png;base64,${Buffer.from(rgbaPng(columns, rows, pixels)).toString('base64')}`;
};
