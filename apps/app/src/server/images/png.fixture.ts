import { deflateSync } from 'node:zlib';

import type { Rgba } from './png';

const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);

  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);

  return out;
};

const pngFile = (width: number, height: number, colorType: number, rows: Uint8Array) => {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, colorType, 0, 0, 0], 8);

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', new Uint8Array()),
    ]),
  );
};

const paeth = (left: number, up: number, upLeft: number) => {
  const guess = left + up - upLeft;
  const toLeft = Math.abs(guess - left);
  const toUp = Math.abs(guess - up);
  const toUpLeft = Math.abs(guess - upLeft);

  if (toLeft <= toUp && toLeft <= toUpLeft) return left;

  return toUp <= toUpLeft ? up : upLeft;
};

const predictions = [
  () => 0,
  (left: number) => left,
  (_left: number, up: number) => up,
  (left: number, up: number) => (left + up) >> 1,
  paeth,
];

export const encodePng = ({ width, height, pixels }: Rgba) => {
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));

  for (let y = 0; y < height; y++) {
    const filter = y % 5;
    const predict = predictions[filter];

    raw[y * (stride + 1)] = filter;

    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const left = i >= 4 ? pixels[at - 4] : 0;
      const up = y > 0 ? pixels[at - stride] : 0;
      const upLeft = y > 0 && i >= 4 ? pixels[at - stride - 4] : 0;

      raw[y * (stride + 1) + 1 + i] = (pixels[at] - predict(left, up, upLeft)) & 0xff;
    }
  }

  return pngFile(width, height, 6, raw);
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

/** A PNG of noise, which no PNG shrinks well, as a busy page's screenshot doesn't, in base64. */
export const noisyPng = (size: number) => {
  const rows = new Uint8Array(size * (size * 3 + 1));
  let seed = 7;

  for (let index = 0; index < rows.length; index += 1) {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    rows[index] = index % (size * 3 + 1) === 0 ? 0 : seed >>> 24;
  }

  return Buffer.from(pngFile(size, size, 2, rows)).toString('base64');
};
