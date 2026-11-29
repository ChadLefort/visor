import { build, parse } from 'plist';
import type { PlistValue } from 'plist';

export type InfoPlist = { [key: string]: PlistValue };

const isDictionary = (value: PlistValue): value is InfoPlist =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Date) &&
  !(value instanceof Uint8Array);

export const readInfoPlist = async (path: string) => {
  const text = await Bun.file(path).text();

  try {
    const value = parse(text);

    return isDictionary(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

export const writeInfoPlist = (path: string, info: InfoPlist) => Bun.write(path, build(info));
