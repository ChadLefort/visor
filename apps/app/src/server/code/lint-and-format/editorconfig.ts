import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, posix, sep } from 'node:path';

import type { CodeEditorConfig } from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';
import { parseFromFilesSync } from 'editorconfig';
import type { ECFile } from 'editorconfig';

import { isCodePath } from '../files/code-access';

const STYLES = ['tab', 'space'] as const;
const ENDINGS = ['lf', 'crlf'] as const;
const MAX_WIDTH = 16;

const widthOf = (value: unknown) => {
  const width = Number(value);

  return Number.isInteger(width) && width >= 1 && width <= MAX_WIDTH ? width : undefined;
};

export const resolveEditorConfig = (root: string, path: string, files: ECFile[]) => {
  // oxlint-disable-next-line typescript/no-deprecated -- the only form that doesn't read from disk, which the symlink guard needs
  const properties = parseFromFilesSync(join(root, path), files, { root, unset: true });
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

// oxlint-disable-next-line visor/comments
// Only a file by that name in the directory: a link leading anywhere else reads as none being there.
const readConfig = async (root: string, dir: string) => {
  try {
    const target = await realpath(join(root, dir, CONFIG_NAME));

    if (!target.startsWith(`${root}${sep}`) || basename(target) !== CONFIG_NAME) return undefined;

    const info = await stat(target);

    return info.isFile() && info.size <= MAX_CONFIG_BYTES ? await readFile(target) : undefined;
  } catch {
    // Missing or unreadable EditorConfig leaves the editor's defaults in effect.

    return undefined;
  }
};

const directoriesUp = (path: string) => {
  const directories: string[] = [];

  for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) directories.push(dir);

  return [...directories, ''];
};

// oxlint-disable-next-line visor/comments
/**
 * What `.editorconfig` files from a file's directory up to the code directory say about it, stopping at
 * `root = true`. This reads those files and nothing else, Git-ignored or not, since they're config,
 * and what comes back is only the four settings, never their text.
 */
export const readEditorConfig = async (directory: string, path: string) => {
  if (!isCodePath(path)) {
    throw new WorkflowControlError('invalid-request', 'Choose a file inside this directory.');
  }

  const root = await realpath(directory);

  const files = await Promise.all(
    directoriesUp(path).map(async (dir) => ({
      name: join(root, dir, CONFIG_NAME),
      contents: await readConfig(root, dir),
    })),
  );

  return resolveEditorConfig(root, path, files);
};
