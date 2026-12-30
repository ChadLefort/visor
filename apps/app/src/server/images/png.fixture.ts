import { deflateSync } from 'node:zlib';

import { PNG_SIGNATURE, pngChunk } from '@visor/brand/image.node';

import type { Rgba } from './png';

export const pngFile = (
  width: number,
  height: number,
  colorType: number,
  rows: Uint8Array,
  extra: Buffer[] = [],
) => {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, colorType, 0, 0, 0], 8);

  return new Uint8Array(
    Buffer.concat([
      PNG_SIGNATURE,
      pngChunk('IHDR', header),
      ...extra,
      pngChunk('IDAT', deflateSync(rows)),
      pngChunk('IEND', new Uint8Array()),
    ]),
  );
};

export const encodePng = ({ width, height, pixels }: Rgba) => {
  const stride = width * 4;
  const rows = new Uint8Array(height * (stride + 1));

  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }

  return pngFile(width, height, 6, rows);
};

type Color = readonly [number, number, number] | readonly [number, number, number, number];

export const paint = (
  width: number,
  height: number,
  color: (x: number, y: number) => Color,
): Rgba => {
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [red, green, blue, alpha = 255] = color(x, y);

      pixels.set([red, green, blue, alpha], (y * width + x) * 4);
    }
  }

  return { width, height, pixels };
};

export const gradientPng = (width: number, height: number) =>
  Buffer.from(encodePng(paint(width, height, (x) => [x % 256, 0, 0]))).toString('base64');

export const noisyPng = (size: number) => {
  const rows = new Uint8Array(size * (size * 3 + 1));
  let seed = 7;

  for (let index = 0; index < rows.length; index += 1) {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    rows[index] = index % (size * 3 + 1) === 0 ? 0 : seed >>> 24;
  }

  return Buffer.from(pngFile(size, size, 2, rows)).toString('base64');
};
