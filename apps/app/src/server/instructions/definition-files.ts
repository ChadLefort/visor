import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';

import { DEFINITION_FILE_LIMIT } from '@visor/shared/agents/definition-files';
import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';

import { latestByName } from '~/server/workflow/definition-catalog';

import { canWrite } from './instructions';

const TOO_LARGE = "It's over 64 KB, more than a definition can hold.";
const NOT_MARKDOWN = 'Its link leads to something other than a .md file.';

export const checkSize = <C>(text: string, check: (text: string) => C): C | { error: string } =>
  Buffer.byteLength(text) > DEFINITION_FILE_LIMIT ? { error: TOO_LARGE } : check(text);

export const requireReadable = (checked: { look: unknown } | { error: string }) => {
  if ('error' in checked) throw new RequestError('invalid-request', checked.error);
};

export const readContent = async <C extends object>(path: string, check: (text: string) => C) => {
  try {
    const real = await realpath(path);

    if (extname(real) !== '.md') return { writable: false, text: '', error: NOT_MARKDOWN };

    const info = await stat(real);

    if (!info.isFile() || info.size > DEFINITION_FILE_LIMIT) {
      return { writable: false, text: '', error: info.isFile() ? TOO_LARGE : "It isn't a file." };
    }

    const text = await readFile(real, 'utf8');

    return { writable: await canWrite(real), text, ...check(text) };
  } catch {
    return { writable: false, text: '', error: "Visor can't read it." };
  }
};

export const entriesOf = async (directory: string) => {
  try {
    return await readdir(directory);
  } catch (error) {
    if (isMissing(error)) return [];

    throw new RequestError('unavailable', `Visor can't read ${directory}.`, { cause: error });
  }
};

export const distinctDirectories = async <F extends { path: string }>(directories: F[]) => {
  const upper = new Map<string, F>();

  for (const directory of directories) {
    upper.set(await realpath(directory.path).catch(() => directory.path), directory);
  }

  return directories.filter((directory) => [...upper.values()].includes(directory));
};

type Ranked = { replaced?: true; replaces?: true };

export const withPrecedence = <F extends { name: string } & Ranked>(rows: F[][]) => {
  const files = rows.flat();
  const winners = new Set(latestByName(files).values());

  return files.map((file, at): F => {
    if (!winners.has(file)) return { ...file, replaced: true };

    return files.slice(0, at).some((it) => it.name === file.name)
      ? { ...file, replaces: true }
      : file;
  });
};

const taken = async (directory: string, name: string, except?: string) =>
  (await entriesOf(directory)).some(
    (entry) => entry.toLowerCase() === `${name}.md`.toLowerCase() && entry !== `${except ?? ''}.md`,
  );

/** A file that's there, and Markdown: never a link that leads a save to some other file. */
export const requireFile = async (path: string, name: string) => {
  if (!(await lstat(path).catch(() => undefined))) {
    throw new RequestError('not-found', `${name}.md isn't in that directory any more.`);
  }

  if (extname(await realpath(path).catch(() => path)) !== '.md') {
    throw new RequestError('invalid-request', NOT_MARKDOWN);
  }
};

export const createFile = async (directory: string, name: string, text: string) => {
  await mkdir(directory, { recursive: true });

  if (await taken(directory, name)) {
    throw new RequestError('invalid-request', `${name} is already in that directory.`);
  }

  await writeFile(join(directory, `${name}.md`), text, { flag: 'wx' });
};

// oxlint-disable-next-line visor/comments
/** Renames the file itself in its directory: a link, never what it leads to. */
export const renameFile = async (path: string, to: string) => {
  const directory = dirname(path);

  if (await taken(directory, to, basename(path, '.md'))) {
    throw new RequestError('invalid-request', `${to} is already in that directory.`);
  }

  await rename(path, join(directory, `${to}.md`));
};
