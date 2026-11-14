// A handful of fixed signatures; `file-type` would bring an async reader for formats Visor never shows.
const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0) =>
  prefix.every((byte, index) => bytes[at + index] === byte);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF87 = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61];
const GIF89 = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];

/** The type a picture's first bytes say it is, whatever its name; undefined for anything else. */
export const sniffImageType = (bytes: Uint8Array) => {
  if (startsWith(bytes, PNG)) return 'image/png';

  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';

  if (startsWith(bytes, GIF87) || startsWith(bytes, GIF89)) return 'image/gif';

  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return 'image/webp';

  if (startsWith(bytes, [0, 0, 1, 0])) return 'image/x-icon';

  return undefined;
};
