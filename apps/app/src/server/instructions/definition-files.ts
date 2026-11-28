// What subagent and council files share as Settings lists and edits them. Each kind finds its own
// files; these act on one once it has.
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

import { DEFINITION_FILE_LIMIT } from '@visor/shared/definition-files';
import { isMissing } from '@visor/shared/fs-errors';
import { RequestError } from '@visor/shared/responses';

import { latestByName } from '~/server/workflow/definition-catalog';

import { canWrite } from './instructions';

const TOO_LARGE = "It's over 64 KB, more than a definition can hold.";
const NOT_MARKDOWN = 'Its link leads to something other than a .md file.';

/** What `check` reads from a definition's text, once it's small enough for the catalog to read. */
export const checkSize = <C>(text: string, check: (text: string) => C): C | { error: string } =>
  Buffer.byteLength(text) > DEFINITION_FILE_LIMIT ? { error: TOO_LARGE } : check(text);

/** Refuses text Visor can't read, for the mistake the editor shows. */
export const requireReadable = (checked: { look: unknown } | { error: string }) => {
  if ('error' in checked) throw new RequestError('invalid-request', checked.error);
};

/** A file's text and what `check` makes of it, or why the catalog can't read the file at all. */
export const readContent = async <C extends object>(path: string, check: (text: string) => C) => {
  try {
    const real = await realpath(path);

    if (extname(real) !== '.md') return { writable: false, text: '', error: NOT_MARKDOWN };

    const info = await stat(real);

    if (!info.isFile() || info.size > DEFINITION_FILE_LIMIT)
      return { writable: false, text: '', error: info.isFile() ? TOO_LARGE : "It isn't a file." };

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

/** Two folders that are one on disk, like a profile folder linked to Pi's, list once, as the upper. */
export const distinctFolders = async <F extends { path: string }>(folders: F[]) => {
  const upper = new Map<string, F>();

  for (const folder of folders)
    upper.set(await realpath(folder.path).catch(() => folder.path), folder);

  return folders.filter((folder) => [...upper.values()].includes(folder));
};

type Ranked = { replaced?: true; replaces?: true };

/**
 * Folders come lowest first, each file in the order its folder's walk found it, and the catalog's
 * rule picks the file holding a name that conversations get.
 */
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
  if (!(await lstat(path).catch(() => undefined)))
    throw new RequestError('not-found', `${name}.md isn't in that folder any more.`);

  if (extname(await realpath(path).catch(() => path)) !== '.md')
    throw new RequestError('invalid-request', NOT_MARKDOWN);
};

/** A new file in its folder, unless one there already has its name in any case. */
export const createFile = async (directory: string, name: string, text: string) => {
  await mkdir(directory, { recursive: true });

  if (await taken(directory, name))
    throw new RequestError('invalid-request', `${name} is already in that folder.`);

  await writeFile(join(directory, `${name}.md`), text, { flag: 'wx' });
};

/** Renames the file itself in its folder: a link, never what it leads to. */
export const renameFile = async (path: string, to: string) => {
  const directory = dirname(path);

  if (await taken(directory, to, basename(path, '.md')))
    throw new RequestError('invalid-request', `${to} is already in that folder.`);

  await rename(path, join(directory, `${to}.md`));
};
