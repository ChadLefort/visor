import type { Color } from './colors';

const grow = (grid: number[][]): number[][] => {
  const size = grid.length;

  return Array.from({ length: size * 2 }, (_, y) =>
    Array.from({ length: size * 2 }, (__, x) => {
      const quarter = [0, 2, 3, 1][(y < size ? 0 : 2) + (x < size ? 0 : 1)] ?? 0;

      return 4 * (grid[y % size]?.[x % size] ?? 0) + quarter;
    }),
  );
};

const BAYER = grow(grow(grow([[0]]))).map((row) => row.map((value) => (value + 0.5) / 64));

export const gridAt = (x: number, y: number) => BAYER[y & 7]?.[x & 7] ?? 0;

export type Ink = 'shell' | 'accent' | 'shade' | 'hollow';

export type Inks = Record<Ink, Color>;

export interface Dot {
  light: number;
  ink: Ink;
  behind?: Ink;
}

export const dither = (
  canvas: HTMLCanvasElement,
  inks: Inks,
  at: (x: number, y: number) => Dot | undefined,
) => {
  const context = canvas.getContext('2d');

  if (!context) return;

  const { width, height } = canvas;
  const image = context.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dot = at(x, y);
      const ink = dot && (dot.light > gridAt(x, y) ? dot.ink : dot.behind);

      if (ink) image.data.set([...inks[ink], 255], (y * width + x) * 4);
    }
  }

  context.putImageData(image, 0, 0);
};

export const speckle = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43_758.5453;

  return value - Math.floor(value);
};
