import { channels } from '@visor/shared/appearance/themes';

import { clamp, gridAt } from '../dither/grid';
import { rgbaPng } from '../image.node';
import { MASCOT_INKS } from '../mascot-mark';

type Rgb = readonly number[];

const LENS = 0.56;
const IRIS = 0.37;
const PUPIL = 0.14;
const GLINT = { x: -0.16, y: -0.18, radius: 0.09 };

const SHELL_EDGE = 0.74;
const SOFTNESS = 0.8;
const FEWEST_DOTS = 36;
const LARGEST_DOT = 4;

const WHITE = channels('#ffffff');
const BLACK = channels(MASCOT_INKS.void);
const SHELL = [channels(MASCOT_INKS.hollow), channels(MASCOT_INKS.shell)];

const mix = (from: Rgb, to: Rgb, share: number): Rgb =>
  from.map((value, at) => value + ((to[at] ?? 0) - value) * share);

// oxlint-disable-next-line visor/comments -- Windows' taskbar is nearly white by default, and so is the shell
const EDGE = mix(channels(MASCOT_INKS.shell), BLACK, 0.45);

const eyeInks = (accent: string) => {
  const color = channels(accent);

  return {
    rim: color,
    ring: mix(color, BLACK, 0.62),
    iris: [mix(color, BLACK, 0.5), color, mix(color, WHITE, 0.3)],
  };
};

type Inks = ReturnType<typeof eyeInks>;

type Place = { x: number; y: number; u: number; v: number; dot: number };

const toned = (tones: readonly Rgb[], light: number, { x, y }: Place) => {
  const at = clamp(light) * (tones.length - 1);
  const step = Math.floor(at + 0.5 + (gridAt(x, y) - 0.5) * SOFTNESS);

  return tones[Math.min(tones.length - 1, step)] ?? BLACK;
};

const lensAt = (place: Place, from: number, inks: Inks) => {
  const { x, y, u, v, dot } = place;
  const glint = Math.hypot(u - GLINT.x, v - GLINT.y);

  if (glint < Math.max(GLINT.radius, 0.72 * dot)) return WHITE;

  if (from < PUPIL) return BLACK;

  if (from < IRIS) return toned(inks.iris, 0.5 + (u + v) * 0.6, place);

  const near = (LENS - from) / (LENS - IRIS);

  return near > 0.35 + gridAt(x, y) * 0.9 - (u + v) * 0.2 ? inks.ring : BLACK;
};

const shellAt = (place: Place, from: number, inks: Inks) => {
  const { x, y, u, v, dot } = place;
  const outer = clamp((from - SHELL_EDGE) / (1 - SHELL_EDGE));
  const below = clamp((u * 0.6 + v * 0.8) * 1.3 + 0.1);

  if (outer * below > gridAt(x + 1, y) + 0.12) return inks.rim;

  if (from > 1 - dot) return EDGE;

  return toned(SHELL, 0.22 + 0.67 * Math.sqrt(1 - from * from) - 0.21 * u - 0.3 * v, place);
};

const inkAt = (place: Place, inks: Inks) => {
  const from = Math.min(1, Math.hypot(place.u, place.v));

  return from > LENS ? shellAt(place, from, inks) : lensAt(place, from, inks);
};

const dotFor = (size: number) => {
  let dot = Math.min(LARGEST_DOT, Math.max(1, Math.floor(size / FEWEST_DOTS)));

  while (size % dot) dot--;

  return dot;
};

export const eyeIconPng = (size: number, accent: string, dot = dotFor(size)) => {
  const inks = eyeInks(accent);
  const radius = size / 2;
  const stride = size * 4 + 1;
  const rows = Buffer.alloc(stride * size);
  const place = (cell: number) => ((cell + 0.5) * dot) / radius - 1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const shown = clamp(radius + 0.5 - Math.hypot(x + 0.5 - radius, y + 0.5 - radius));

      if (!shown) continue;

      const [column, row] = [Math.floor(x / dot), Math.floor(y / dot)];
      const cell = { x: column, y: row, u: place(column), v: place(row), dot: dot / radius };

      rows.set(
        [...inkAt(cell, inks).map(Math.round), Math.round(shown * 255)],
        y * stride + 1 + x * 4,
      );
    }
  }

  return rgbaPng(size, size, rows);
};
