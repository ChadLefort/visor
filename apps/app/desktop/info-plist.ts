import { build, parse } from 'plist';
import type { PlistValue } from 'plist';
import * as z from 'zod/mini';

export type InfoPlist = { [key: string]: PlistValue };

const InfoPlistSchema = z.record(z.string(), z.custom<PlistValue>());

export const readInfoPlist = async (path: string) => {
  const text = await Bun.file(path).text();

  try {
    return InfoPlistSchema.safeParse(parse(text)).data;
  } catch {
    return undefined;
  }
};

export const writeInfoPlist = (path: string, info: InfoPlist) => Bun.write(path, build(info));
