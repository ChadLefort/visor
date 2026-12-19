import { channels } from '@visor/shared/appearance/themes';

import { MASCOT_LAYERS, MASCOT_STEEL } from './mascot-mark';

/**
 * The startup mark's size in CSS pixels. The launch intro and the loader both draw it at this size,
 * centred, so the hand-off between them doesn't move. Two CSS pixels to a mark pixel keeps it sharp
 * at every pixel ratio.
 */
export const STARTUP_MARK_SIZE = 128;

export const MASCOT_SIZE = 64;

export const MASCOT_VIEW_BOX = `0 0 ${MASCOT_SIZE} ${MASCOT_SIZE}`;

export type MascotTone = keyof typeof MASCOT_STEEL | 'glow' | 'glowdim';

// The accent halfway to black, rounded down as the browser's colour-mix rounds it.
const halfToBlack = (color: string) =>
  color.startsWith('#')
    ? `#${channels(color)
        .map((value) =>
          Math.floor(value / 2)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`
    : `color-mix(in srgb, ${color} 50%, black)`;

// oxlint-disable-next-line visor/comments -- the frame's Chrome 106 has no color-mix
// The frame names its own glowdim, since its browser can't mix one.
export const toneColor = (tone: MascotTone, glow: string, glowdim?: string) => {
  if (tone === 'glow') {
    return glow;
  }

  if (tone === 'glowdim') {
    return glowdim ?? halfToBlack(glow);
  }

  return MASCOT_STEEL[tone];
};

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

type Layer = { tone: MascotTone; d: string };

const LENS: ReadonlySet<MascotTone> = new Set(['void', 'glowdim', 'glow']);
const PUPIL: ReadonlySet<MascotTone> = new Set(['glowdim', 'glow']);

export const MASCOT_PARTS = {
  body: MASCOT_LAYERS.filter(({ tone }) => !LENS.has(tone) && tone !== 'spec'),
  lens: MASCOT_LAYERS.filter(({ tone }) => LENS.has(tone))
    .map(({ d }) => d)
    .join(''),
  pupil: MASCOT_LAYERS.filter(({ tone }) => PUPIL.has(tone)),
  glint: MASCOT_LAYERS.filter(({ tone }) => tone === 'spec'),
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

  const paint = (layers: readonly Layer[], dx = 0, dy = 0) => {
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

export const mascotBounds = () => {
  const drawn = mascotGrid().flatMap((row, y) =>
    row.flatMap((tone, x) => (tone ? [[x, y] as const] : [])),
  );

  const xs = drawn.map(([x]) => x);
  const ys = drawn.map(([, y]) => y);

  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs) + 1,
    bottom: Math.max(...ys) + 1,
  };
};

/**
 * The middle of the sphere's own outline in grid pixels, `[x, y]`. The sphere sits a pixel above the
 * grid's middle, so icons centre this rather than the grid.
 */
export const mascotCentre = () => {
  const { left, top, right, bottom } = mascotBounds();

  return [(left + right) / 2, (top + bottom) / 2] as const;
};

export const MASCOT_TILE = { mark: 56, radius: 12 };

export const markStart = (side: number, centre: number, mark: number) =>
  side / 2 - (centre * mark) / MASCOT_SIZE;

export const mascotSample = (
  grid: (MascotTone | undefined)[][],
  accent: string,
  [left, top, right, bottom]: readonly [number, number, number, number],
) => {
  const sum = [0, 0, 0];
  let covered = 0;

  for (let y = Math.floor(top); y < Math.ceil(bottom); y++) {
    for (let x = Math.floor(left); x < Math.ceil(right); x++) {
      const tone = grid[y]?.[x];

      if (!tone) {
        continue;
      }

      const share =
        (Math.min(right, x + 1) - Math.max(left, x)) * (Math.min(bottom, y + 1) - Math.max(top, y));

      for (const [index, value] of channels(toneColor(tone, accent)).entries()) {
        sum[index] = (sum[index] ?? 0) + value * share;
      }

      covered += share;
    }
  }

  const area = (right - left) * (bottom - top);

  return {
    alpha: covered / area,
    color: covered ? sum.map((value) => Math.round(value / covered)) : [0, 0, 0],
  };
};
