import { deflateSync } from 'node:zlib';

import type { Rgba } from '@/server/images/png';

const chunk = (type: string, data: Uint8Array) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  const named = new Uint8Array([...type].map((letter) => letter.charCodeAt(0)));

  view.setUint32(0, data.length);
  out.set(named, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, Bun.hash.crc32(out.subarray(4, 8 + data.length)));

  return out;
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

/** An RGBA PNG of `image`, its rows taking each filter the format has in turn. */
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

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);

  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;

  return new Uint8Array(
    Buffer.concat([
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', new Uint8Array()),
    ]),
  );
};

/** An opaque picture `width` by `height` painted by `paint(x, y)`, which answers each pixel's RGB. */
export const paint = (
  width: number,
  height: number,
  paint: (x: number, y: number) => readonly [number, number, number],
): Rgba => {
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) pixels.set([...paint(x, y), 255], (y * width + x) * 4);

  return { width, height, pixels };
};
