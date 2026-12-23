import { clamp, gridAt } from '../dither/dither';
import { DOT } from '../dither/keep-painted';
import type { Cells } from './cells';

export interface Fronts {
  dotted: number;
  sharp: number;
}

export type Arrange = (x: number, y: number) => number | readonly [number, number, number];

const reachOf = ({ columns, rows }: Cells) =>
  Float32Array.from({ length: columns * rows }, (_, at) => {
    const x = at % columns;
    const y = (at - x) / columns;

    return ((x / columns) * 0.62 + (y / rows) * 0.38) * 0.74 + gridAt(x, y) * 0.26;
  });

const smallOf = ({ columns, rows }: Cells) => {
  const canvas = document.createElement('canvas');

  canvas.width = columns;
  canvas.height = rows;

  return canvas;
};

export const cellsIn = (box: Element) => {
  const { width, height } = box.getBoundingClientRect();

  return { columns: Math.ceil(width / DOT), rows: Math.ceil(height / DOT) };
};

export const developer = (canvas: HTMLCanvasElement, image: HTMLImageElement, cells: Cells) => {
  const { columns, rows, light, tint, behind } = cells;
  const reach = reachOf(cells);
  const context = canvas.getContext('2d');
  const small = smallOf(cells);
  const smallContext = small.getContext('2d');
  const scale = DOT * Math.min(2, Math.ceil(devicePixelRatio));

  canvas.width = columns * scale;
  canvas.height = rows * scale;
  canvas.style.width = `${columns * DOT}px`;
  canvas.style.height = `${rows * DOT}px`;

  const layer = (paint: (data: Uint8ClampedArray) => void) => {
    if (!context || !smallContext) return;

    const pixels = smallContext.createImageData(columns, rows);

    paint(pixels.data);
    smallContext.putImageData(pixels, 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(small, 0, 0, canvas.width, canvas.height);
  };

  const paintSharp = (sharp: number) => (data: Uint8ClampedArray) => {
    for (const [at, reached] of reach.entries()) if (reached <= sharp) data[at * 4 + 3] = 255;
  };

  const paintDots =
    ({ dotted, sharp }: Fronts, arrange: Arrange) =>
    (data: Uint8ClampedArray) => {
      for (let at = 0; at < reach.length; at++) {
        const reached = reach[at] ?? 1;

        if (reached <= sharp || reached > dotted) continue;

        const x = at % columns;
        const y = (at - x) / columns;
        const from = arrange(x, y);
        const own = typeof from !== 'number';
        const lit = own || (light[from] ?? 0) > gridAt(x, y);

        for (let channel = 0; channel < 3; channel++) {
          data[at * 4 + channel] =
            (own ? from[channel] : (lit ? tint : behind)[from * 3 + channel]) ?? 0;
        }

        data[at * 4 + 3] = 255;
      }
    };

  return (fronts: Fronts, arrange: Arrange = (x, y) => y * columns + x) => {
    if (!context) return;

    context.clearRect(0, 0, canvas.width, canvas.height);

    if (fronts.sharp > 0) {
      const { width, height } = image.getBoundingClientRect();
      const size = scale / DOT;

      layer(paintSharp(fronts.sharp));
      context.globalCompositeOperation = 'source-in';
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width * size, height * size);
      context.globalCompositeOperation = 'source-over';
    }

    if (fronts.sharp < 1) layer(paintDots(fronts, arrange));
  };
};

const LEAD = 0.7;
const CROSSING = 1.1;

export const DEVELOPED = LEAD + CROSSING;

export const frontsAt = (elapsed: number): Fronts => ({
  dotted: clamp(elapsed / CROSSING),
  sharp: clamp((elapsed - LEAD) / CROSSING),
});
