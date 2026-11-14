import { inflateSync } from 'node:zlib';

/** An image's pixels, three bytes each, red, green and blue, row by row from the top left. */
export type Pixels = { width: number; height: number; rgb: Uint8Array };

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

// Bytes per pixel of each 8-bit color type: grey, RGB, grey and alpha, RGBA.
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

const MAX_PIXELS = 1_000_000;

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
      throw new Error('The PNG has an unknown row filter.');
  }
};

// Undoes each row's filter, leaving the rows packed without their filter bytes.
const unfilter = (data: Uint8Array, height: number, stride: number, bpp: number) => {
  const rows = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const row = y * stride;

    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? rows[row + i - bpp] : 0;
      const up = y > 0 ? rows[row - stride + i] : 0;
      const upLeft = y > 0 && i >= bpp ? rows[row - stride + i - bpp] : 0;

      rows[row + i] = (data[from + i] + predict(filter, left, up, upLeft)) & 0xff;
    }
  }

  return rows;
};

type Header = { width: number; height: number; channels: number };

const readHeader = (view: DataView, at: number, length: number): Header => {
  if (length !== 13) throw new Error('The PNG header is malformed.');

  const width = view.getUint32(at);
  const height = view.getUint32(at + 4);
  const depth = view.getUint8(at + 8);
  const channels = CHANNELS[view.getUint8(at + 9)];
  const plain = view.getUint8(at + 10) === 0 && view.getUint8(at + 11) === 0;
  const interlaced = view.getUint8(at + 12) !== 0;

  if (!width || !height || width * height > MAX_PIXELS) throw new Error('The PNG is too big.');

  if (depth !== 8 || !channels || !plain || interlaced)
    throw new Error('The PNG is not 8-bit, non-interlaced grey or color.');

  return { width, height, channels };
};

/**
 * Decodes an 8-bit, non-interlaced PNG of grey or color, with or without alpha, as `Bun.Image`
 * writes it. Alpha is dropped. Throws on anything else or anything malformed.
 */
export const decodePng = (bytes: Uint8Array): Pixels => {
  if (bytes.length < 8 || SIGNATURE.some((byte, index) => bytes[index] !== byte))
    throw new Error('Not a PNG.');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  let header: Header | undefined;
  let at = 8;

  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = at + 8;

    if (data + length + 4 > bytes.length) throw new Error('The PNG is cut short.');

    if (type === 'IHDR') header = readHeader(view, data, length);
    else if (type === 'IDAT') parts.push(bytes.subarray(data, data + length));
    else if (type === 'IEND') break;

    at = data + length + 4;
  }

  if (!header || !parts.length) throw new Error('The PNG has no image.');

  const { width, height, channels } = header;
  const stride = width * channels;
  const expected = height * (stride + 1);
  const data = inflateSync(Buffer.concat(parts), { maxOutputLength: expected });

  if (data.length !== expected) throw new Error('The PNG is cut short.');

  const rows = unfilter(data, height, stride, channels);
  const rgb = new Uint8Array(width * height * 3);

  for (let pixel = 0; pixel < width * height; pixel++) {
    const from = pixel * channels;
    const grey = channels < 3;

    rgb[pixel * 3] = rows[from];
    rgb[pixel * 3 + 1] = rows[grey ? from : from + 1];
    rgb[pixel * 3 + 2] = rows[grey ? from : from + 2];
  }

  return { width, height, rgb };
};
