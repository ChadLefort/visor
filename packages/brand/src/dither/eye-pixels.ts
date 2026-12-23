import { eyeAt, GLINT, LENS, lensLight, lidAt, lidded, lidLight } from './eye';
import type { Gaze } from './eye';
import { gridAt, litInk } from './grid';
import type { Color, sentinelInks } from './inks';

const AHEAD: Gaze = { x: 0, y: 0 };

export const pixelOf = ([red, green, blue]: Color, alpha = 255) =>
  ((alpha << 24) | (blue << 16) | (green << 8) | red) >>> 0;

// oxlint-disable-next-line visor/comments -- the wall frame's tablet drops frames while it collects garbage
/** Draws the eye into pixels it is given, and allocates nothing after this first call. */
export const eyePixels = (
  pixels: Uint32Array,
  cells: number,
  inks: ReturnType<typeof sentinelInks>,
) => {
  const radius = cells * 0.49;
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;
  const lens: { at: number; u: number; v: number; threshold: number }[] = [];
  const accent = pixelOf(inks.accent);
  const shell = pixelOf(inks.shell);
  const shade = pixelOf(inks.shade);

  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const [at, u, v] = [y * cells + x, place(x), place(y)];

      if (Math.hypot(u, v) <= LENS) {
        lens.push({ at, u, v, threshold: gridAt(x, y) });
      } else {
        const ink = litInk(eyeAt(u, v, AHEAD, 0, radius), x, y);

        pixels[at] = ink ? pixelOf(inks[ink]) : 0;
      }
    }
  }

  return (gaze: Gaze, t: number) => {
    const lid = lidAt(t);

    for (const { at, u, v, threshold } of lens) {
      if (lidded(v, lid)) {
        pixels[at] = lidLight(u, v) > threshold ? shell : shade;
      } else {
        const light = lensLight(u, v, gaze, t, radius);

        pixels[at] = light === GLINT ? shell : light > threshold ? accent : shade;
      }
    }
  };
};
