import { build, parse, type PlistValue } from 'plist';

export type InfoPlist = { [key: string]: PlistValue };

const isDictionary = (value: PlistValue): value is InfoPlist =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Date) &&
  !(value instanceof Uint8Array);

/** A bundle's Info.plist as its top-level dictionary, or nothing when it isn't one. */
export const readInfoPlist = async (path: string) => {
  const text = await Bun.file(path).text();

  try {
    const value = parse(text);

    return isDictionary(value) ? value : undefined;
  } catch {
    // Malformed plist data cannot supply bundle metadata.

    return undefined;
  }
};

export const writeInfoPlist = (path: string, info: InfoPlist) => Bun.write(path, build(info));
