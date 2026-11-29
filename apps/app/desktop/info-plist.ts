import { build, parse } from 'plist';
import type { PlistValue } from 'plist';

export type InfoPlist = { [key: string]: PlistValue };

export const readInfoPlist = async (path: string) => {
  const text = await Bun.file(path).text();

  try {
    const info = parse(text);

    return typeof info === 'object' &&
      !Array.isArray(info) &&
      !(info instanceof Date) &&
      !(info instanceof Uint8Array)
      ? info
      : undefined;
  } catch {
    return undefined;
  }
};

export const writeInfoPlist = (path: string, info: InfoPlist) => Bun.write(path, build(info));
