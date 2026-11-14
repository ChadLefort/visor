/**
 * A QR code of a link's address, for a phone to read off the frame: byte mode (UTF-8), error
 * correction level M, which survives a photo taken at an angle or in glare without making the code
 * much denser, the smallest version from 1 to 40 that holds it, and the mask with the lowest
 * penalty, as ISO/IEC 18004 sets them out. An address past version 40's 2,331 bytes has no code.
 *
 * The native frame has the same encoder in `logic/Qr.kt`; both are tested against
 * `qr-cases.ts`.
 */

/** Dark modules, row by row, without the quiet zone: `size` by `size`. */
export type QrCode = { version: number; mask: number; size: number; dark: boolean[] };

/** The four modules of light ground a reader needs around the code. */
export const QUIET_ZONE = 4;

// Level M, by version from 1: error correction codewords per block, and blocks.
const ECC_PER_BLOCK = [
  10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28,
  28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
];

const BLOCKS = [
  1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26,
  28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
];

/** Level M's two format bits. */
const LEVEL_M = 0;

const MAX_VERSION = 40;

/** UTF-8, a lone surrogate as U+FFFD, as both frames write it. */
export const utf8 = (text: string) => {
  const bytes: number[] = [];

  for (let at = 0; at < text.length; at++) {
    let code = text.charCodeAt(at);
    const next = text.charCodeAt(at + 1);

    if (code >= 0xd800 && code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      at++;
    } else if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd;

    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000)
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
  }

  return bytes;
};

/** The modules a version has for data and error correction, outside every function pattern. */
const rawModules = (version: number) => {
  let modules = (16 * version + 128) * version + 64;

  if (version >= 2) {
    const aligns = Math.floor(version / 7) + 2;

    modules -= (25 * aligns - 10) * aligns - 55;

    if (version >= 7) modules -= 36;
  }

  return modules;
};

const blocksOf = (version: number) => BLOCKS[version - 1] ?? 1;

const eccOf = (version: number) => ECC_PER_BLOCK[version - 1] ?? 0;

/** The data codewords a version holds at level M. */
export const dataCodewords = (version: number) =>
  Math.floor(rawModules(version) / 8) - eccOf(version) * blocksOf(version);

const countBits = (version: number) => (version < 10 ? 8 : 16);

/** The most bytes a version holds in byte mode at level M. */
export const byteCapacity = (version: number) =>
  Math.floor((dataCodewords(version) * 8 - 4 - countBits(version)) / 8);

/** Where a version's alignment patterns' centers sit along each side. */
export const alignmentPositions = (version: number) => {
  if (version === 1) return [];

  const count = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;

  const step =
    version === 32 ? 26 : Math.floor((version * 4 + count * 2 + 1) / (count * 2 - 2)) * 2;

  const positions = [6];

  for (let at = size - 7; positions.length < count; at -= step) positions.splice(1, 0, at);

  return positions;
};

// Reed-Solomon over GF(256) with the polynomial 0x11D, as the specification's.

const multiply = (x: number, y: number) => {
  let product = 0;

  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((y >>> bit) & 1) * x;
  }

  return product;
};

const divisor = (degree: number) => {
  const result: number[] = Array.from({ length: degree }, () => 0);
  let root = 1;

  result[degree - 1] = 1;

  for (let step = 0; step < degree; step++) {
    for (let at = 0; at < degree; at++) {
      result[at] = multiply(result[at] ?? 0, root);

      if (at + 1 < degree) result[at] = (result[at] ?? 0) ^ (result[at + 1] ?? 0);
    }

    root = multiply(root, 0x02);
  }

  return result;
};

/** A block's error correction codewords. */
export const errorCodewords = (data: readonly number[], degree: number) => {
  const by = divisor(degree);
  const result: number[] = Array.from({ length: degree }, () => 0);

  for (const byte of data) {
    const factor = byte ^ (result.shift() ?? 0);

    result.push(0);

    for (let at = 0; at < degree; at++)
      result[at] = (result[at] ?? 0) ^ multiply(by[at] ?? 0, factor);
  }

  return result;
};

/** The data codewords: mode, count, the bytes, the terminator and padding. */
const dataOf = (bytes: readonly number[], version: number) => {
  const bits: number[] = [];

  const put = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit--) bits.push((value >>> bit) & 1);
  };

  const capacity = dataCodewords(version) * 8;

  put(0b0100, 4);
  put(bytes.length, countBits(version));

  for (const byte of bytes) put(byte, 8);

  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);

  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);

  const codewords: number[] = [];

  for (let at = 0; at < bits.length; at += 8)
    codewords.push(bits.slice(at, at + 8).reduce((byte, bit) => (byte << 1) | bit, 0));

  return codewords;
};

/** The data split into blocks, each with its error correction, interleaved as they're placed. */
export const interleave = (data: readonly number[], version: number) => {
  const count = blocksOf(version);
  const ecc = eccOf(version);
  const raw = Math.floor(rawModules(version) / 8);
  const short = count - (raw % count);
  const shortLength = Math.floor(raw / count);
  const blocks: number[][] = [];

  for (let block = 0, at = 0; block < count; block++) {
    const length = shortLength - ecc + (block < short ? 0 : 1);
    const part = data.slice(at, at + length);

    at += length;
    // A short block gets a gap so every block lines up for interleaving.
    blocks.push([...part, ...(block < short ? [-1] : []), ...errorCodewords(part, ecc)]);
  }

  const result: number[] = [];

  for (let column = 0; column <= shortLength; column++)
    for (const block of blocks) {
      const codeword = block[column];

      if (codeword !== undefined && codeword >= 0) result.push(codeword);
    }

  return result;
};

/** The 15 format bits for level M and a mask, with their BCH code, masked. */
export const formatBits = (mask: number) => {
  const data = (LEVEL_M << 3) | mask;
  let remainder = data;

  for (let step = 0; step < 10; step++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);

  return ((data << 10) | remainder) ^ 0x5412;
};

/** The 18 version bits from version 7, with their BCH code. */
export const versionBits = (version: number) => {
  let remainder = version;

  for (let step = 0; step < 12; step++)
    remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);

  return (version << 12) | remainder;
};

/** A code being drawn: its modules and which of them belong to function patterns. */
class Grid {
  readonly dark: boolean[];
  readonly fixed: boolean[];

  constructor(readonly size: number) {
    this.dark = Array.from({ length: size * size }, () => false);
    this.fixed = Array.from({ length: size * size }, () => false);
  }

  set(x: number, y: number, dark: boolean) {
    this.dark[y * this.size + x] = dark;
    this.fixed[y * this.size + x] = true;
  }

  at(x: number, y: number) {
    return this.dark[y * this.size + x] === true;
  }
}

const drawFinder = (grid: Grid, cx: number, cy: number) => {
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));

      if (x >= 0 && x < grid.size && y >= 0 && y < grid.size)
        grid.set(x, y, distance !== 2 && distance !== 4);
    }
};

const drawFormat = (grid: Grid, mask: number) => {
  const bits = formatBits(mask);
  const bit = (at: number) => ((bits >>> at) & 1) === 1;
  const { size } = grid;

  // Around the top left finder.
  for (let at = 0; at <= 5; at++) grid.set(8, at, bit(at));

  grid.set(8, 7, bit(6));
  grid.set(8, 8, bit(7));
  grid.set(7, 8, bit(8));

  for (let at = 9; at < 15; at++) grid.set(14 - at, 8, bit(at));

  // Again by the other two.
  for (let at = 0; at < 8; at++) grid.set(size - 1 - at, 8, bit(at));

  for (let at = 8; at < 15; at++) grid.set(8, size - 15 + at, bit(at));

  grid.set(8, size - 8, true);
};

const drawVersion = (grid: Grid, version: number) => {
  if (version < 7) return;

  const bits = versionBits(version);

  for (let at = 0; at < 18; at++) {
    const dark = ((bits >>> at) & 1) === 1;
    const a = grid.size - 11 + (at % 3);
    const b = Math.floor(at / 3);

    grid.set(a, b, dark);
    grid.set(b, a, dark);
  }
};

const drawFunctions = (grid: Grid, version: number) => {
  const { size } = grid;

  for (let at = 0; at < size; at++) {
    grid.set(6, at, at % 2 === 0);
    grid.set(at, 6, at % 2 === 0);
  }

  drawFinder(grid, 3, 3);
  drawFinder(grid, size - 4, 3);
  drawFinder(grid, 3, size - 4);

  const positions = alignmentPositions(version);
  const last = positions.length - 1;

  positions.forEach((y, row) =>
    positions.forEach((x, column) => {
      // Not where a finder is.
      if (
        (row === 0 && column === 0) ||
        (row === 0 && column === last) ||
        (row === last && column === 0)
      )
        return;

      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          grid.set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );

  // Reserved for now; drawn for real once the mask is chosen.
  drawFormat(grid, 0);
  drawVersion(grid, version);
};

/** The codewords up and down the columns in pairs, right to left, round the function patterns. */
const drawCodewords = (grid: Grid, codewords: readonly number[]) => {
  const { size } = grid;
  let bit = 0;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;

    for (let step = 0; step < size; step++)
      for (let side = 0; side < 2; side++) {
        const x = right - side;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - step : step;

        if (grid.fixed[y * size + x] || bit >= codewords.length * 8) continue;

        grid.dark[y * size + x] = (((codewords[bit >>> 3] ?? 0) >>> (7 - (bit & 7))) & 1) === 1;
        bit++;
      }
  }
};

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const applyMask = (grid: Grid, mask: number) => {
  const flips = MASKS[mask] ?? MASKS[0];

  for (let y = 0; y < grid.size; y++)
    for (let x = 0; x < grid.size; x++)
      if (!grid.fixed[y * grid.size + x] && flips?.(x, y))
        grid.dark[y * grid.size + x] = !grid.dark[y * grid.size + x];
};

// The penalty rules' weights.
const N1 = 3;
const N2 = 3;
const N3 = 40;
const N4 = 10;

/** Finder-like runs, 1:1:3:1:1 with four light either side, in the last seven runs of a line. */
const finderLike = (runs: readonly number[]) => {
  const [before = 0, a = 0, b = 0, c = 0, d = 0, e = 0, after = 0] = runs;
  const core = a > 0 && b === a && c === a * 3 && d === a && e === a;

  return (
    (core && before >= a * 4 && after >= a ? 1 : 0) +
    (core && after >= a * 4 && before >= a ? 1 : 0)
  );
};

/** One row or column's penalty: runs of five or more, and finder-like patterns. */
const linePenalty = (size: number, darkAt: (at: number) => boolean) => {
  // The newest run first; the light margin counts as part of the runs at either end.
  const runs = [0, 0, 0, 0, 0, 0, 0];

  const end = (length: number) => {
    runs.pop();
    runs.unshift(runs[0] === 0 ? length + size : length);
  };

  let penalty = 0;
  let color = false;
  let length = 0;

  for (let at = 0; at < size; at++) {
    if (darkAt(at) === color) {
      length++;

      if (length === 5) penalty += N1;
      else if (length > 5) penalty++;
    } else {
      end(length);

      if (!color) penalty += finderLike(runs) * N3;

      color = darkAt(at);
      length = 1;
    }
  }

  if (color) {
    end(length);
    length = 0;
  }

  end(length + size);

  return penalty + finderLike(runs) * N3;
};

const penaltyOf = (grid: Grid) => {
  const { size } = grid;
  let penalty = 0;

  for (let at = 0; at < size; at++) {
    penalty += linePenalty(size, (x) => grid.at(x, at));
    penalty += linePenalty(size, (y) => grid.at(at, y));
  }

  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) {
      const color = grid.at(x, y);

      if (
        color === grid.at(x + 1, y) &&
        color === grid.at(x, y + 1) &&
        color === grid.at(x + 1, y + 1)
      )
        penalty += N2;
    }

  const dark = grid.dark.filter(Boolean).length;
  const total = size * size;

  return penalty + (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * N4;
};

/** The smallest version that holds `count` bytes, or undefined past version 40. */
export const versionFor = (count: number) => {
  for (let version = 1; version <= MAX_VERSION; version++)
    if (byteCapacity(version) >= count) return version;

  return undefined;
};

/** `text` as a QR code, or undefined when it's too long for one. */
export const encodeQr = (text: string): QrCode | undefined => {
  const bytes = utf8(text);
  const version = versionFor(bytes.length);

  if (version === undefined) return undefined;

  const grid = new Grid(version * 4 + 17);

  drawFunctions(grid, version);
  drawCodewords(grid, interleave(dataOf(bytes, version), version));

  let best = 0;
  let lowest = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    applyMask(grid, mask);
    drawFormat(grid, mask);

    const penalty = penaltyOf(grid);

    if (penalty < lowest) {
      best = mask;
      lowest = penalty;
    }

    applyMask(grid, mask);
  }

  applyMask(grid, best);
  drawFormat(grid, best);

  return { version, mask: best, size: grid.size, dark: grid.dark };
};

// The last address encoded and its code.
let last: { text: string; code: QrCode | undefined } | undefined;

/** `text`'s code, kept: opening the same link again doesn't encode it again. */
export const qrFor = (text: string) => {
  if (last?.text !== text) last = { text, code: encodeQr(text) };

  return last.code;
};

/** The modules as rows of 1s and 0s, which the shared cases compare. */
export const describeQr = (code: QrCode) => {
  const rows: string[] = [];

  for (let y = 0; y < code.size; y++)
    rows.push(
      code.dark
        .slice(y * code.size, (y + 1) * code.size)
        .map((dark) => (dark ? '1' : '0'))
        .join(''),
    );

  return rows.join('\n');
};
