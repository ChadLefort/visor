import { channels } from '@visor/shared/appearance/themes';

import { SENTINEL_LAYERS, SENTINEL_STEEL } from './sentinel-mark';

/**
 * The startup mark's size in CSS pixels. The launch intro and the loader both draw it at this size,
 * centred, so the hand-off between them doesn't move. Two CSS pixels to a mark pixel keeps it sharp
 * at every pixel ratio.
 */
export const STARTUP_MARK_SIZE = 128;

/** The mark's pixel grid is this many pixels on a side. */
export const SENTINEL_SIZE = 64;

/** The `viewBox` every drawing of the mark uses: its pixel grid. */
export const SENTINEL_VIEW_BOX = `0 0 ${SENTINEL_SIZE} ${SENTINEL_SIZE}`;

export type SentinelTone = keyof typeof SENTINEL_STEEL | 'glow' | 'glowdim';

// The accent halfway to black, rounded down as the browser's colour-mix rounds it.
const halfToBlack = (hex: string) =>
  `#${channels(hex)
    .map((value) =>
      Math.floor(value / 2)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/**
 * A tone's colour with the eye in `glow`. Glowdim defaults to the glow halfway to black, as the
 * app's CSS mixes it, so the launch image's eye matches the loader's to the bit; the app passes its
 * own CSS for both.
 */
export const toneColor = (tone: SentinelTone, glow: string, glowdim?: string) => {
  if (tone === 'glow') return glow;

  if (tone === 'glowdim') return glowdim ?? halfToBlack(glow);

  return SENTINEL_STEEL[tone];
};

type Layer = { tone: SentinelTone; d: string };

const LENS: readonly SentinelTone[] = ['void', 'glowdim', 'glow'];
const PUPIL: readonly SentinelTone[] = ['glowdim', 'glow'];

/**
 * Sentinel in the parts that move apart: the body with the eye's bezel; the lens, the dark glass;
 * the pupil, which looks around inside the lens; and the glint, which stays on the glass.
 */
export const SENTINEL_PARTS = {
  body: SENTINEL_LAYERS.filter(({ tone }) => !LENS.includes(tone) && tone !== 'spec'),
  lens: SENTINEL_LAYERS.filter(({ tone }) => LENS.includes(tone))
    .map(({ d }) => d)
    .join(''),
  pupil: SENTINEL_LAYERS.filter(({ tone }) => PUPIL.includes(tone)),
  glint: SENTINEL_LAYERS.filter(({ tone }) => tone === 'spec'),
};

const RUN = /M(\d+) (\d+)h(\d+)/g;

const runs = (d: string) =>
  [...d.matchAll(RUN)].flatMap(([, x, y, width]) =>
    Array.from({ length: Number(width) }, (_, step) => [Number(x) + step, Number(y)] as const),
  );

/**
 * The mark as a grid of tones, rows of columns, undefined where it's clear. The pupil can look
 * `pupilX` and `pupilY` whole pixels off centre, as the loader and the greeting move it, and shows
 * only through the lens.
 */
export const sentinelGrid = (pupilX = 0, pupilY = 0) => {
  const grid: (SentinelTone | undefined)[][] = Array.from({ length: SENTINEL_SIZE }, () =>
    Array.from({ length: SENTINEL_SIZE }),
  );

  const lens = new Set(runs(SENTINEL_PARTS.lens).map(([x, y]) => `${x},${y}`));

  // The pupil shows only through the lens, so it clips to it.
  const paint = (layers: readonly Layer[], dx = 0, dy = 0) => {
    for (const { tone, d } of layers)
      for (const [x, y] of runs(d)) {
        const row = grid[y + dy];

        if (row && ((dx === 0 && dy === 0) || lens.has(`${x + dx},${y + dy}`))) row[x + dx] = tone;
      }
  };

  paint(SENTINEL_PARTS.body);
  paint([{ tone: 'void', d: SENTINEL_PARTS.lens }]);
  paint(SENTINEL_PARTS.pupil, pupilX, pupilY);
  paint(SENTINEL_PARTS.glint);

  return grid;
};

/**
 * The middle of the sphere's own outline in grid pixels, `[x, y]`. The sphere sits a pixel above the
 * grid's middle, so icons centre this rather than the grid.
 */
export const sentinelCentre = () => {
  const drawn = sentinelGrid().flatMap((row, y) =>
    row.flatMap((tone, x) => (tone ? [[x, y]] : [])),
  );

  const middle = (axis: 0 | 1) => {
    const values = drawn.map((point) => point[axis] ?? 0);

    return (Math.min(...values) + Math.max(...values) + 1) / 2;
  };

  return [middle(0), middle(1)] as const;
};

/** The favicon's tile in grid pixels: the mark's width on it and its corners' radius. */
export const SENTINEL_TILE = { mark: 56, radius: 12 };

/**
 * Where a mark `mark` pixels wide starts along a side `side` pixels long, so that the sphere's
 * centre, `centre` grid pixels in, lands in the side's middle.
 */
export const markStart = (side: number, centre: number, mark: number) =>
  side / 2 - (centre * mark) / SENTINEL_SIZE;

/**
 * The mark's colour over a box of its grid, from (`left`, `top`) to (`right`, `bottom`) in mark
 * pixels: each covered pixel weighed by how much of it the box covers, with `alpha` the share that
 * isn't clear. Images draw the mark at any size through this, and the CLI shrinks it to a few cells.
 */
export const sentinelSample = (
  grid: (SentinelTone | undefined)[][],
  accent: string,
  [left, top, right, bottom]: readonly [number, number, number, number],
) => {
  const sum = [0, 0, 0];
  let covered = 0;

  for (let y = Math.floor(top); y < Math.ceil(bottom); y++)
    for (let x = Math.floor(left); x < Math.ceil(right); x++) {
      const tone = grid[y]?.[x];

      if (!tone) continue;

      const share =
        (Math.min(right, x + 1) - Math.max(left, x)) * (Math.min(bottom, y + 1) - Math.max(top, y));

      for (const [index, value] of channels(toneColor(tone, accent)).entries())
        sum[index] = (sum[index] ?? 0) + value * share;

      covered += share;
    }

  const area = (right - left) * (bottom - top);

  return {
    alpha: covered / area,
    color: covered ? sum.map((value) => Math.round(value / covered)) : [0, 0, 0],
  };
};
