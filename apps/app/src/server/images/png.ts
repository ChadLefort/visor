import { inflateSync } from 'node:zlib';

/**
 * A decoded image: `width` by `height` pixels, four bytes each, red, green, blue and alpha, row by
 * row from the top left.
 */
export type Rgba = { width: number; height: number; pixels: Uint8Array };

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// Bytes per pixel for 8-bit grayscale, RGB, palette, grayscale with alpha, and RGBA.
const CHANNELS: Partial<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

// Vacuum maps are about a thousand pixels a side and photos are shrunk well below it first; a
// header claiming more is refused before anything that size is allocated.
const MAX_SIDE = 4096;

type Header = { width: number; height: number; type: number; step: number };

// The neighbour a Paeth-filtered byte was predicted from.
const paeth = (left: number, up: number, upLeft: number) => {
  const guess = left + up - upLeft;
  const toLeft = Math.abs(guess - left);
  const toUp = Math.abs(guess - up);
  const toUpLeft = Math.abs(guess - upLeft);

  if (toLeft <= toUp && toLeft <= toUpLeft) return left;

  return toUp <= toUpLeft ? up : upLeft;
};

// What a row's filter predicted a byte from: none, left, up, their average, or Paeth.
const predict = (filter: number, left: number, up: number, upLeft: number) => {
  switch (filter) {
    case 0:
      return 0;
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return (left + up) >> 1;
    case 4:
      return paeth(left, up, upLeft);
    default:
      throw new Error(`PNG row filter ${filter} isn't one PNG has.`);
  }
};

// Undoes each row's filter: `raw` holds a filter byte before every row, and the rows come back
// packed without them.
const unfilter = (raw: Uint8Array, rowBytes: number, height: number, step: number) => {
  const out = new Uint8Array(rowBytes * height);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (rowBytes + 1)];
    const source = y * (rowBytes + 1) + 1;
    const row = y * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const left = x >= step ? out[row + x - step] : 0;
      const up = y > 0 ? out[row - rowBytes + x] : 0;
      const upLeft = y > 0 && x >= step ? out[row - rowBytes + x - step] : 0;

      out[row + x] = (raw[source + x] + predict(filter, left, up, upLeft)) & 255;
    }
  }

  return out;
};

const readHeader = (body: Uint8Array): Header => {
  if (body.length !== 13) throw new Error('That PNG has a malformed header.');

  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const width = view.getUint32(0);
  const height = view.getUint32(4);
  const type = body[9];
  const step = CHANNELS[type];

  // Depth, then compression, filter and interlace methods.
  if (body[8] !== 8 || body[10] !== 0 || body[11] !== 0 || body[12] !== 0)
    throw new Error('Only 8-bit, non-interlaced PNGs decode here.');

  if (!step) throw new Error('That PNG has a color type this decoder lacks.');

  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE)
    throw new Error(`That PNG isn't 1 to ${MAX_SIDE} pixels a side.`);

  return { width, height, type, step };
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
        const gray = data[i * (type === 0 ? 1 : 2)];

        pixels.set([gray, gray, gray, type === 4 ? data[i * 2 + 1] : 255], at);
        break;
      }
      case 2:
        pixels.set([data[i * 3], data[i * 3 + 1], data[i * 3 + 2], 255], at);
        break;
      case 3: {
        const index = data[i];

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
 * Decodes a PNG of 8-bit channels drawn in one pass, as map images and `Bun.Image`'s own are:
 * grayscale, RGB or a palette, with or without alpha. Anything else, like 16-bit or interlaced
 * images, or anything malformed, is refused.
 */
export const decodePng = (bytes: Uint8Array): Rgba => {
  if (bytes.length < 8 || SIGNATURE.some((value, index) => bytes[index] !== value))
    throw new Error("That isn't a PNG.");

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data: Uint8Array[] = [];
  let header: Header | undefined;
  let palette: Uint8Array | undefined;
  let alphas: Uint8Array | undefined;

  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));

    // The chunk's body and its checksum, which isn't checked.
    if (at + 12 + length > bytes.length) throw new Error('That PNG is cut short.');

    const body = bytes.subarray(at + 8, at + 8 + length);

    if (type === 'IHDR') header = readHeader(body);
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') alphas = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;

    at += length + 12;
  }

  if (!header || !data.length) throw new Error('That PNG has no image.');

  const rowBytes = header.width * header.step;
  // Each row is a filter byte and its pixels, so the image can't inflate to more than that.
  const expected = (rowBytes + 1) * header.height;
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: expected });

  if (raw.length !== expected) throw new Error('That PNG is cut short.');

  return {
    width: header.width,
    height: header.height,
    pixels: toRgba(unfilter(raw, rowBytes, header.height, header.step), header, palette, alphas),
  };
};
