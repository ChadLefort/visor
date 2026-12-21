import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, posix, sep } from 'node:path';

import type { CodeEditorConfig } from '@visor/shared/code/code';
import { RequestError } from '@visor/shared/responses';
import type { ECFile } from 'editorconfig';
import { LRUCache } from 'lru-cache';

import { isCodePath } from '../files/code-access';

const STYLES = ['tab', 'space'] as const;
const ENDINGS = ['lf', 'crlf'] as const;
const MAX_WIDTH = 16;

const widthOf = (value: unknown) => {
  const width = Number(value);

  return Number.isInteger(width) && width >= 1 && width <= MAX_WIDTH ? width : undefined;
};

const resolveEditorConfig = async (root: string, path: string, files: ECFile[]) => {
  const editorconfig = await import('editorconfig');

  // oxlint-disable-next-line typescript/no-deprecated -- the only form that doesn't read from disk, which the symlink guard needs
  const properties = editorconfig.parseFromFilesSync(join(root, path), files, {
    root,
    unset: true,
  });

  const indentStyle = STYLES.find((style) => style === properties.indent_style);
  const endOfLine = ENDINGS.find((ending) => ending === properties.end_of_line);
  // `indent_size = tab` with no `tab_width` stays `tab`, which is no width at all.
  const indentSize = widthOf(properties.indent_size);
  const tabWidth = widthOf(properties.tab_width);

  return {
    ...(indentStyle ? { indentStyle } : {}),
    ...(indentSize ? { indentSize } : {}),
    ...(tabWidth ? { tabWidth } : {}),
    ...(endOfLine ? { endOfLine } : {}),
  } satisfies CodeEditorConfig;
};

const CONFIG_NAME = '.editorconfig';
const MAX_CONFIG_BYTES = 64 * 1024;
const EMPTY_CONFIG: CodeEditorConfig = {};

const configFileCache = new LRUCache<string, { stamp: string; contents: Buffer | undefined }>({
  max: 256,
});

const resolvedCache = new LRUCache<string, { stamp: string; config: CodeEditorConfig }>({
  max: 1024,
});

const readConfig = async (root: string, dir: string) => {
  const candidate = join(root, dir, CONFIG_NAME);

  try {
    const info = await stat(candidate, { bigint: true });
    const stamp = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
    const cached = configFileCache.get(candidate);

    if (cached && cached.stamp === stamp) return { stamp, contents: cached.contents };

    const target = await realpath(candidate);

    if (!target.startsWith(`${root}${sep}`) || basename(target) !== CONFIG_NAME) {
      configFileCache.set(candidate, { stamp, contents: undefined });

      return { stamp, contents: undefined };
    }

    const contents =
      info.isFile() && Number(info.size) <= MAX_CONFIG_BYTES ? await readFile(target) : undefined;

    configFileCache.set(candidate, { stamp, contents });

    return { stamp, contents };
  } catch {
    // Missing or unreadable EditorConfig leaves the editor's defaults in effect.

    return { stamp: '-', contents: undefined };
  }
};

const directoriesUp = (path: string) => {
  const directories: string[] = [];

  for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) directories.push(dir);

  return [...directories, ''];
};

export const readEditorConfig = async (directory: string, path: string) => {
  if (!isCodePath(path)) {
    throw new RequestError('invalid-request', 'Choose a file inside this directory.');
  }

  const root = await realpath(directory);

  const found = await Promise.all(
    directoriesUp(path).map(async (dir) => ({
      name: join(root, dir, CONFIG_NAME),
      ...(await readConfig(root, dir)),
    })),
  );

  if (found.every(({ contents }) => contents === undefined)) return EMPTY_CONFIG;

  const stamp = found.map((item) => item.stamp).join('|');
  const key = `${root}\0${path}`;
  const cached = resolvedCache.get(key);

  if (cached && cached.stamp === stamp) return cached.config;

  const config = await resolveEditorConfig(
    root,
    path,
    found.map(({ name, contents }) => ({ name, contents })),
  );

  resolvedCache.set(key, { stamp, config });

  return config;
};
