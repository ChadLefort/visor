import { sentinelGrid } from './sentinel';

// Sentinel's launch intro, which the installed app, the desktop window and the CLI all play: the
// mark shows whole, its eye flickers on, then looks left and right once and comes back to centre.
// The app's loader and the CLI's scan the same look around.

const sphere = () => {
  const drawn = sentinelGrid().flatMap((row, y) =>
    row.flatMap((tone, x) => (tone ? [[x, y] as const] : [])),
  );

  const xs = drawn.map(([x]) => x);
  const ys = drawn.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];

  return { left, top, size: Math.max(Math.max(...xs) - left, Math.max(...ys) - top) + 1 };
};

/** The sphere's box in the mark's grid, without its empty margin, so a small render fills with it. */
export const SPHERE = sphere();

/** How many mark pixels the pupil looks to either side when it scans. */
export const SENTINEL_REACH = 4;

/**
 * How far the pupil looks either side as it reads typing. Reading looks down as well as across, so
 * it stops a pixel short of the scan's reach to keep the pupil in the lens.
 */
export const READ_REACH = SENTINEL_REACH - 1;

/** Where the pupil looks to read a point `across` a line, from 0 at its start to 1 at its end. */
export const readingColumn = (across: number) =>
  Math.round(-READ_REACH + 2 * READ_REACH * Math.min(1, Math.max(0, across)));

/** How long typed text takes per letter, which the pupil reads along with. */
export const LETTER_MS = 110;

/** How long the eye keeps looking down after the last letter before it looks back up. */
export const IDLE_MS = 1000;

const swing = (side: -1 | 1) =>
  Array.from(
    { length: 2 * SENTINEL_REACH },
    (_, step) => side * Math.min(step + 1, 2 * SENTINEL_REACH - step),
  );

const LOOK = [0, ...swing(-1), 0, ...swing(1), 0];

/** The loader's scan: a look around, then a rest, a step every tenth of a second. */
export const SCAN = [...LOOK, 0, 0, 0, 0, 0];

/** How long one scan takes; `loading.css`'s `sentinel-scan` keyframes play it. */
export const SCAN_MS = SCAN.length * 100;

// When the eye turns on or off.
const FLICKER = [
  [100, true],
  [160, false],
  [220, true],
  [280, false],
  [360, true],
] as const;

// A brisk look: the whole intro is under a second and a half, so it never holds the app back long.
const SWEEP = { from: 450, step: 35 };

/** When the intro has looked back to centre and held a moment. */
export const INTRO_MS = SWEEP.from + LOOK.length * SWEEP.step + 100;

export type IntroFrame = {
  lit: boolean;
  /** How far the pupil looks to the side, in the 64 pixel mark's pixels. */
  eye: number;
};

export const introFrame = (ms: number): IntroFrame => {
  const sweep = Math.floor((ms - SWEEP.from) / SWEEP.step);

  return {
    lit: FLICKER.findLast(([at]) => ms >= at)?.[1] ?? false,
    eye: sweep < 0 ? 0 : (LOOK[sweep] ?? 0),
  };
};
