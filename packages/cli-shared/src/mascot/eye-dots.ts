import { eyeAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';
import { litInk } from '@visor/brand/dither/grid';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { channels } from '@visor/shared/appearance/themes';
import type { Theme } from '@visor/shared/appearance/themes';

import { eyeInks } from './eye-inks';

// oxlint-disable-next-line visor/comments -- how Unicode lays out braille
// A braille character holds two dots across and four down, in one colour.
const DOTS = [
  { x: 0, y: 0, bit: 1 },
  { x: 0, y: 1, bit: 2 },
  { x: 0, y: 2, bit: 4 },
  { x: 1, y: 0, bit: 8 },
  { x: 1, y: 1, bit: 16 },
  { x: 1, y: 2, bit: 32 },
  { x: 0, y: 3, bit: 64 },
  { x: 1, y: 3, bit: 128 },
];

const BLANK = 0x28_00;

type EyeCell = { char: string; fg?: string };

type Ink = keyof ReturnType<typeof eyeInks>;

const DRAWN: Record<Theme['scheme'], readonly Ink[]> = {
  dark: ['shell', 'accent'],
  light: ['shade', 'hollow', 'accent'],
};

const schemeOf = (page: string): Theme['scheme'] =>
  channels(page).reduce((sum, value) => sum + value, 0) < 384 ? 'dark' : 'light';

const toHex = (color: readonly number[]) =>
  `#${color.map((value) => value.toString(16).padStart(2, '0')).join('')}`;

const mostUsed = (inks: readonly Ink[]) => {
  const uses = (ink: Ink) => inks.filter((each) => each === ink).length;

  return inks.toSorted((a, b) => uses(b) - uses(a))[0];
};

export const eyeDots = (hex: CliColors, rows: number, gaze: Gaze, t: number): EyeCell[][] => {
  const inks = eyeInks(hex);
  const drawn = DRAWN[schemeOf(hex.panel)];
  const size = rows * 4;
  const radius = size * 0.49;
  const place = (dot: number) => (dot + 0.5 - size / 2) / radius;

  const cellAt = (column: number, row: number): EyeCell => {
    const dots = DOTS.flatMap(({ bit, ...dot }) => {
      const [x, y] = [column * 2 + dot.x, row * 4 + dot.y];
      const ink = litInk(eyeAt(place(x), place(y), gaze, t, radius), x, y);

      return ink && drawn.includes(ink) ? [{ bit, ink }] : [];
    });

    const ink = mostUsed(dots.map((dot) => dot.ink));
    const bits = dots.reduce((sum, dot) => (dot.ink === ink ? sum + dot.bit : sum), 0);

    // oxlint-disable-next-line visor/comments -- some fonts draw empty braille as faint circles
    // An empty cell is a space, since some fonts draw a braille character with no dots as eight hollow ones.
    return ink ? { char: String.fromCodePoint(BLANK + bits), fg: toHex(inks[ink]) } : { char: ' ' };
  };

  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: rows * 2 }, (__, column) => cellAt(column, row)),
  );
};
