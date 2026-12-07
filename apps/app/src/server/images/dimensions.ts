export type ImageDimensions = {
  width: number;
  height: number;
};

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const GIF87_SIG = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;
const GIF89_SIG = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;
const RIFF_SIG = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_SIG = [0x57, 0x45, 0x42, 0x50] as const;
const EXIF_PREFIX = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] as const;
const VP8_START = [0x9d, 0x01, 0x2a] as const;

const SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const matches = (bytes: Uint8Array, prefix: readonly number[], at = 0) =>
  at + prefix.length <= bytes.length && prefix.every((byte, index) => bytes[at + index] === byte);

const ascii4 = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0, bytes[at + 3] ?? 0);

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const orient = (
  width: number,
  height: number,
  orientation: number,
): ImageDimensions | undefined => {
  if (width <= 0 || height <= 0) return undefined;

  return orientation >= 5 && orientation <= 8
    ? { width: height, height: width }
    : { width, height };
};

const tiffOrientation = (bytes: Uint8Array) => {
  if (bytes.length < 8) return 1;

  const little = bytes[0] === 0x49 && bytes[1] === 0x49;
  const big = bytes[0] === 0x4d && bytes[1] === 0x4d;

  if (!little && !big) return 1;

  const view = viewOf(bytes);

  if (view.getUint16(2, little) !== 0x2a) return 1;

  const ifd = view.getUint32(4, little);

  if (ifd < 8 || ifd + 2 > bytes.length) return 1;

  const count = view.getUint16(ifd, little);

  for (let index = 0; index < count; index++) {
    const pos = ifd + 2 + index * 12;

    if (pos + 12 > bytes.length) break;

    if (view.getUint16(pos, little) !== 0x01_12) continue;

    const type = view.getUint16(pos + 2, little);
    const values = view.getUint32(pos + 4, little);

    if (type !== 3 || values < 1) return 1;

    const value = view.getUint16(pos + 8, little);

    return value >= 1 && value <= 8 ? value : 1;
  }

  return 1;
};

const exifOrientation = (payload: Uint8Array) =>
  tiffOrientation(matches(payload, EXIF_PREFIX) ? payload.subarray(6) : payload);

const TRUNCATED = 'truncated';

type Parsed = ImageDimensions | typeof TRUNCATED | undefined;

const pngDimensions = (bytes: Uint8Array): Parsed => {
  if (bytes.length < 24) return TRUNCATED;

  const view = viewOf(bytes);

  if (view.getUint32(8, false) !== 13 || ascii4(bytes, 12) !== 'IHDR') return undefined;

  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  let orientation = 1;

  // oxlint-disable-next-line visor/comments
  // Browsers take orientation only from an eXIf chunk ahead of the image data.
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) return TRUNCATED;

    const length = view.getUint32(at, false);
    const type = ascii4(bytes, at + 4);

    if (type === 'IDAT' || type === 'IEND') break;

    if (length > bytes.length - at - 12) return TRUNCATED;

    if (type === 'eXIf') orientation = exifOrientation(bytes.subarray(at + 8, at + 8 + length));

    at += 12 + length;
  }

  return orient(width, height, orientation);
};

const gifDimensions = (bytes: Uint8Array): Parsed => {
  if (bytes.length < 10) return TRUNCATED;

  const view = viewOf(bytes);

  return orient(view.getUint16(6, true), view.getUint16(8, true), 1);
};

const webpChunkDimensions = (
  bytes: Uint8Array,
  view: DataView,
  fourcc: string,
  data: number,
  size: number,
): ImageDimensions | undefined => {
  if (fourcc === 'VP8X' && size >= 10) {
    const width =
      1 + ((bytes[data + 4] ?? 0) | ((bytes[data + 5] ?? 0) << 8) | ((bytes[data + 6] ?? 0) << 16));

    const height =
      1 + ((bytes[data + 7] ?? 0) | ((bytes[data + 8] ?? 0) << 8) | ((bytes[data + 9] ?? 0) << 16));

    return { width, height };
  }

  if (
    fourcc === 'VP8 ' &&
    size >= 10 &&
    ((bytes[data] ?? 1) & 1) === 0 &&
    matches(bytes, VP8_START, data + 3)
  ) {
    return {
      width: view.getUint16(data + 6, true) & 0x3f_ff,
      height: view.getUint16(data + 8, true) & 0x3f_ff,
    };
  }

  if (fourcc === 'VP8L' && size >= 5 && bytes[data] === 0x2f) {
    const bits = view.getUint32(data + 1, true);

    return { width: (bits & 0x3f_ff) + 1, height: ((bits >> 14) & 0x3f_ff) + 1 };
  }

  return undefined;
};

const VP8X_EXIF_FLAG = 0x08;

const webpDimensions = (bytes: Uint8Array): Parsed => {
  if (bytes.length < 12) return TRUNCATED;

  const view = viewOf(bytes);
  let width = 0;
  let height = 0;
  let orientation = 1;
  let needsExif = false;

  for (let at = 12; !width || needsExif;) {
    if (at + 8 > bytes.length) return TRUNCATED;

    const fourcc = ascii4(bytes, at);
    const size = view.getUint32(at + 4, true);
    const data = at + 8;

    if (size > bytes.length - data) return TRUNCATED;

    if (fourcc === 'VP8X' && size >= 10) needsExif = ((bytes[data] ?? 0) & VP8X_EXIF_FLAG) !== 0;

    if (fourcc === 'EXIF') {
      needsExif = false;
      orientation = exifOrientation(bytes.subarray(data, data + size));
    } else if (!width) {
      const found = webpChunkDimensions(bytes, view, fourcc, data, size);

      if (found) {
        width = found.width;
        height = found.height;
      }
    }

    at = data + size + (size & 1);
  }

  return orient(width, height, orientation);
};

const jpegDimensions = (bytes: Uint8Array): Parsed => {
  if (bytes.length < 4) return TRUNCATED;

  const view = viewOf(bytes);
  let width = 0;
  let height = 0;
  let orientation = 1;

  for (let at = 2; ;) {
    if (at >= bytes.length) return TRUNCATED;

    if (bytes[at] !== 0xff) break;

    while (at < bytes.length && bytes[at] === 0xff) at++;

    if (at >= bytes.length) return TRUNCATED;

    const marker = bytes[at++] ?? 0;

    if (marker === 0xd9 || marker === 0xda) break;

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (at + 2 > bytes.length) return TRUNCATED;

    const length = view.getUint16(at, false);

    if (length < 2) break;

    if (at + length > bytes.length) return TRUNCATED;

    if (marker === 0xe1 && orientation === 1 && matches(bytes, EXIF_PREFIX, at + 2)) {
      orientation = tiffOrientation(bytes.subarray(at + 8, at + length));
    } else if (SOF_MARKERS.has(marker) && length >= 7 && !width) {
      height = view.getUint16(at + 3, false);
      width = view.getUint16(at + 5, false);
    }

    at += length;
  }

  return orient(width, height, orientation);
};

const parseDimensions = (bytes: Uint8Array): Parsed => {
  if (matches(bytes, PNG_SIG)) return pngDimensions(bytes);

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return jpegDimensions(bytes);
  }

  if (matches(bytes, GIF87_SIG) || matches(bytes, GIF89_SIG)) return gifDimensions(bytes);

  if (matches(bytes, RIFF_SIG) && matches(bytes, WEBP_SIG, 8)) return webpDimensions(bytes);

  return undefined;
};

const HEADER_BASE64_LENGTH = 16_384;

export const readImageDimensions = (base64: string): ImageDimensions | undefined => {
  if (base64.length > HEADER_BASE64_LENGTH) {
    const header = parseDimensions(Buffer.from(base64.slice(0, HEADER_BASE64_LENGTH), 'base64'));

    if (header !== TRUNCATED) return header;
  }

  const whole = parseDimensions(Buffer.from(base64, 'base64'));

  return whole === TRUNCATED ? undefined : whole;
};
