import { channels } from '@visor/shared/appearance/themes';

import { MASCOT_INKS, MASCOT_LAYERS, MASCOT_SIZE } from './mascot-mark';
import type { MascotLayer, MascotTone } from './mascot-mark';

/**
 * The startup mark's size in CSS pixels. The launch intro and the loader both draw it at this size,
 * centred, so the hand-off between them doesn't move. Two CSS pixels to a mark pixel keeps it sharp
 * at every pixel ratio.
 */
export const STARTUP_MARK_SIZE = 128;

export const MASCOT_VIEW_BOX = `0 0 ${MASCOT_SIZE} ${MASCOT_SIZE}`;

export const toneColor = (tone: MascotTone, glow: string) =>
  tone === 'glow' || tone === 'rim' ? glow : MASCOT_INKS[tone];

export const MASCOT_GLOW = {
  wide: { reach: 0.086, dark: 18, light: 10 },
  tight: { reach: 0.023, dark: 12, light: 8 },
};

const tint = (accent: string, percent: number) =>
  `color-mix(in srgb, ${accent} ${percent}%, transparent)`;

export const mascotGlow = (size: string, accent: string) =>
  Object.values(MASCOT_GLOW)
    .map(
      ({ reach, dark, light }) =>
        `drop-shadow(0 0 calc(${size} * ${reach}) light-dark(${tint(accent, light)}, ${tint(accent, dark)}))`,
    )
    .join(' ');

const layersOf = (...tones: MascotTone[]) =>
  MASCOT_LAYERS.filter(({ tone }) => tones.includes(tone));

export const MASCOT_PARTS = {
  body: layersOf('hollow', 'shell', 'rim'),
  lens: layersOf('void')
    .map(({ d }) => d)
    .join(''),
  pupil: layersOf('glow'),
  glint: layersOf('glint'),
};

const RUN = /M(\d+) (\d+)h(\d+)/g;

export const runs = (d: string) =>
  [...d.matchAll(RUN)].flatMap(([, x, y, width]) =>
    Array.from({ length: Number(width) }, (_, step) => [Number(x) + step, Number(y)] as const),
  );

export const mascotGrid = (pupilX = 0, pupilY = 0) => {
  const grid: (MascotTone | undefined)[][] = Array.from({ length: MASCOT_SIZE }, () =>
    Array.from({ length: MASCOT_SIZE }),
  );

  const lens = new Set(runs(MASCOT_PARTS.lens).map(([x, y]) => `${x},${y}`));

  const paint = (layers: readonly MascotLayer[], dx = 0, dy = 0) => {
    for (const { tone, d } of layers) {
      for (const [x, y] of runs(d)) {
        const row = grid[y + dy];

        if (row && ((dx === 0 && dy === 0) || lens.has(`${x + dx},${y + dy}`))) {
          row[x + dx] = tone;
        }
      }
    }
  };

  paint(MASCOT_PARTS.body);
  paint([{ tone: 'void', d: MASCOT_PARTS.lens }]);
  paint(MASCOT_PARTS.pupil, pupilX, pupilY);
  paint(MASCOT_PARTS.glint);

  return grid;
};

export const MASCOT_TILE = { mark: 56, radius: 12 };

type Rgb = readonly number[];

export const inkColors = (grid: (MascotTone | undefined)[][], accent: string) => {
  const colors = new Map<MascotTone, Rgb>();

  const colorOf = (tone: MascotTone) => {
    const color = colors.get(tone) ?? channels(toneColor(tone, accent));

    colors.set(tone, color);

    return color;
  };

  return grid.map((row) => row.map((tone) => tone && colorOf(tone)));
};

export const averageColor = (
  dots: (Rgb | undefined)[][],
  [left, top, right, bottom]: readonly [number, number, number, number],
) => {
  const sum = [0, 0, 0];
  let covered = 0;

  for (let y = Math.floor(top); y < Math.ceil(bottom); y++) {
    for (let x = Math.floor(left); x < Math.ceil(right); x++) {
      const dot = dots[y]?.[x];

      if (!dot) continue;

      const share =
        (Math.min(right, x + 1) - Math.max(left, x)) * (Math.min(bottom, y + 1) - Math.max(top, y));

      for (const [index, value] of dot.entries()) sum[index] = (sum[index] ?? 0) + value * share;

      covered += share;
    }
  }

  return {
    alpha: covered / ((right - left) * (bottom - top)),
    color: covered ? sum.map((value) => Math.round(value / covered)) : [0, 0, 0],
  };
};
