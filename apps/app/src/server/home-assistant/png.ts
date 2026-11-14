import { inflateSync } from 'node:zlib';

/** A decoded image: `width` by `height` pixels, four bytes each, red, green, blue and alpha. */
export type Rgba = { width: number; height: number; pixels: Uint8Array };

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// Bytes per pixel for 8-bit grayscale, RGB, palette, grayscale with alpha, and RGBA.
const CHANNELS: Partial<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

type Header = { width: number; height: number; type: number };

// Vacuum maps are about a thousand pixels a side; a header claiming more is refused before
// anything that size is allocated.
const MAX_SIDE = 4096;

const paeth = (left: number, up: number, upLeft: number) => {
  const guess = left + up - upLeft;
  const toLeft = Math.abs(guess - left);
  const toUp = Math.abs(guess - up);
  const toUpLeft = Math.abs(guess - upLeft);

  if (toLeft <= toUp && toLeft <= toUpLeft) return left;

  return toUp <= toUpLeft ? up : upLeft;
};

// Undoes each row's filter in place: `raw` holds a filter byte before every row.
const unfilter = (raw: Uint8Array, rowBytes: number, height: number, step: number) => {
  const out = new Uint8Array(rowBytes * height);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)];
    const source = y * (rowBytes + 1) + 1;
    const row = y * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const value = raw[source + x] ?? 0;
      const left = x >= step ? (out[row + x - step] ?? 0) : 0;
      const up = y > 0 ? (out[row - rowBytes + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= step ? (out[row - rowBytes + x - step] ?? 0) : 0;
      const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter ?? 0];

      if (predicted === undefined) throw new Error(`PNG row filter ${filter} isn't one PNG has.`);

      out[row + x] = (value + predicted) & 255;
    }
  }

  return out;
};

const toRgba = (
  data: Uint8Array,
  { width, height, type }: Header,
  palette?: Uint8Array,
  alphas?: Uint8Array,
) => {
  const pixels = new Uint8Array(width * height * 4);

  for (let i = 0; i < width * height; i++) {
    const at = i * 4;

    switch (type) {
      case 0:
      case 4: {
        const gray = data[i * (type === 0 ? 1 : 2)] ?? 0;

        pixels.set([gray, gray, gray, type === 4 ? (data[i * 2 + 1] ?? 255) : 255], at);
        break;
      }
      case 2:
        pixels.set([data[i * 3] ?? 0, data[i * 3 + 1] ?? 0, data[i * 3 + 2] ?? 0, 255], at);
        break;
      case 3: {
        const index = data[i] ?? 0;

        pixels.set(
          [
            palette?.[index * 3] ?? 0,
            palette?.[index * 3 + 1] ?? 0,
            palette?.[index * 3 + 2] ?? 0,
            alphas?.[index] ?? 255,
          ],
          at,
        );
        break;
      }
      default:
        pixels.set(data.subarray(i * 4, i * 4 + 4), at);
    }
  }

  return pixels;
};

/**
 * Decodes a PNG of 8-bit channels drawn in one pass, as map images are: grayscale, RGB, a palette,
 * with or without alpha. Anything else, like 16-bit or interlaced images, is refused.
 */
export const decodePng = (bytes: Uint8Array): Rgba => {
  if (SIGNATURE.some((value, index) => bytes[index] !== value))
    throw new Error("That isn't a PNG.");

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data: Uint8Array[] = [];
  let header: Header | undefined;
  let palette: Uint8Array | undefined;
  let alphas: Uint8Array | undefined;

  for (let at = 8; at + 8 <= bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);

    if (type === 'IHDR') {
      if (body[8] !== 8 || body[12] !== 0)
        throw new Error('Only 8-bit, non-interlaced PNGs decode here.');

      header = {
        width: view.getUint32(at + 8),
        height: view.getUint32(at + 12),
        type: body[9] ?? -1,
      };
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') alphas = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;

    at += length + 12;
  }

  const step = header && CHANNELS[header.type];

  if (!header || !step) throw new Error('That PNG has a color type this decoder lacks.');

  if (!header.width || !header.height || header.width > MAX_SIDE || header.height > MAX_SIDE)
    throw new Error(`That PNG isn't 1 to ${MAX_SIDE} pixels a side.`);

  // Each row is a filter byte and its pixels, so the image can't inflate to more than that.
  const raw = inflateSync(Buffer.concat(data), {
    maxOutputLength: (header.width * step + 1) * header.height,
  });

  return {
    width: header.width,
    height: header.height,
    pixels: toRgba(
      unfilter(raw, header.width * step, header.height, step),
      header,
      palette,
      alphas,
    ),
  };
};
