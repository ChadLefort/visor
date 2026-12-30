import type { Palette } from '@visor/shared/appearance/themes';

import { drawPng } from '../image.node';
import { eyeAt } from './eye';
import type { Gaze } from './eye';
import { glowAt } from './glow';
import { litInk } from './grid';
import { paletteInks } from './inks';

interface Scene {
  columns: number;
  rows: number;
  eye: { x: number; y: number; radius: number; gaze: Gaze };
  palette: Palette;
}

export const sentinelUrl = ({ columns, rows, eye, palette }: Scene) => {
  const inks = paletteInks(palette);
  const span = Math.max(columns * 0.6, rows);

  const png = drawPng(columns, rows, (x, y) => {
    const [u, v] = [(x + 0.5 - eye.x) / eye.radius, (y + 0.5 - eye.y) / eye.radius];
    const ink = litInk(eyeAt(u, v, eye.gaze, 1), x, y);

    if (ink) return [...inks[ink], 255];

    const glow = glowAt(x, y, { ...eye, span });

    return glow && [...inks[glow.ink], Math.round(glow.strength * 255)];
  });

  return `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
};
