import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { imageType } from '@visor/shared/images/local-images';

const LONGEST = 10_000;
const WORD = /(?:\\.|'[^']*'|"(?:\\.|[^"\\])*"|[^\s'"\\])+/gs;
const QUOTED = /\\(.)|'([^']*)'|"((?:\\.|[^"\\])*)"/gs;

const unquoted = (word: string) =>
  word.replaceAll(
    QUOTED,
    (_match, escaped?: string, single?: string, double?: string) =>
      escaped ?? single ?? double?.replaceAll(/\\(.)/gs, '$1') ?? '',
  );

const pathOf = (word: string) => {
  if (word.startsWith('~/')) return join(homedir(), word.slice(2));

  if (!word.startsWith('file://')) return word;

  try {
    return fileURLToPath(word);
  } catch {
    return word;
  }
};

const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const isImage = (path: string) => isAbsolute(path) && imageType(path) !== undefined && isFile(path);

const readings = (text: string) => [
  [pathOf(text)],
  (text.match(WORD) ?? []).map((word) => pathOf(unquoted(word))),
];

export const pastedImagePaths = (pasted: string) => {
  const text = pasted.trim();

  if (!text || text.length > LONGEST) return undefined;

  return readings(text).find((paths) => paths.length > 0 && paths.every(isImage));
};

export const namedPaths = (typed: string) => {
  const [whole = [], words = []] = readings(typed.trim()).map((paths) =>
    paths.map((path) => resolve(path)),
  );

  return whole.every(isFile) ? whole : words;
};
