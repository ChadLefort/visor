import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import {
  ALL_PROJECTS_MEMORY,
  entriesOf,
  isProjectMemory,
  joinEntries,
  MemoryChangeSchema,
  type MemoryFiles,
} from '@visor/shared/memory';
import { parseRequest } from '@visor/shared/responses';

import { writeFileAtomic } from '~/server/files/write-atomic';

/** The memory files cap what goes into every prompt, the same budget Hermes uses. */
export const MEMORY_LIMITS = { memory: 2200, user: 1375, soul: 8000 } as const;

/** A project's own memory and the one every project reads load together, each within this. */
const PROJECT_MEMORY_LIMIT = 2200;

export const parseMemoryChange = (input: unknown) =>
  parseRequest(MemoryChangeSchema, input, 'Provide SOUL.md, MEMORY.md or USER.md.');

type MemoryFile = keyof typeof MEMORY_LIMITS;

const NAMES: Record<MemoryFile, string> = {
  soul: 'SOUL.md',
  memory: 'MEMORY.md',
  user: 'USER.md',
};

type Place = { path: string; limit: number; name: string };

const isFile = (id: string): id is MemoryFile => Object.hasOwn(NAMES, id);

// A project's folder is named for it, with a hash of its path so two of one name stay apart.
const projectFolder = (project: string) => {
  const name =
    basename(project)
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'project';

  return `${name}-${createHash('sha256').update(project).digest('hex').slice(0, 8)}`;
};

/**
 * Where a memory is kept: the persona and the bot's two files at the top of the folder,
 * PROJECTS.md for what every project reads, and each project's own under `projects`.
 */
const placeOf = (folder: string, id: string): Place => {
  if (isFile(id))
    return { path: join(folder, NAMES[id]), limit: MEMORY_LIMITS[id], name: NAMES[id] };

  if (id === ALL_PROJECTS_MEMORY)
    return { path: join(folder, 'PROJECTS.md'), limit: PROJECT_MEMORY_LIMIT, name: 'PROJECTS.md' };

  if (isProjectMemory(id))
    return {
      path: join(folder, 'projects', projectFolder(id), 'MEMORY.md'),
      limit: PROJECT_MEMORY_LIMIT,
      name: `${basename(id)}'s memory`,
    };

  throw new Error('No memory has that name.');
};

// Written atomically, so a crash never leaves half a file and a link a chat left isn't written through.
const writeMemoryFile = async ({ path, limit, name }: Place, text: string) => {
  if (text.length > limit)
    throw new Error(`${name} is limited to ${limit} characters; this is ${text.length}.`);

  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  await writeFileAtomic(path, text.trim() ? `${text.trim()}\n` : '');
};

// The memory files read as their entries. Chats can change this folder, so a link is never
// followed: one to a secret would put it in every prompt.
const readMemoryText = async (folder: string, file: string) => {
  try {
    const handle = await open(
      placeOf(folder, file).path,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );

    const text = (await handle.readFile('utf8').finally(() => handle.close())).trim();

    return file === 'soul' ? text : joinEntries(entriesOf(text));
  } catch (error) {
    // A missing file or a link that isn't followed holds nothing; any other failure means the
    // file has entries this can't see.
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ELOOP') return '';

    throw error;
  }
};

export const createMemoryFiles = (folder: string) => {
  const place = (id: string) => placeOf(folder, id);

  const readText = (file: string) => readMemoryText(folder, file);

  // Unreadable memory is omitted from the agent's context.
  const read = (file: string) => readText(file).catch(() => '');

  const write = (file: string, text: string) => writeMemoryFile(place(file), text);

  // One change at a time per file, so chats saving at once never drop each other's entries.
  const queues = new Map<string, Promise<unknown>>();

  const update = (file: string, change: (text: string) => string) => {
    const next = (queues.get(file) ?? Promise.resolve()).then(async () => {
      const text = change(await readText(file));

      await write(file, text);

      return text;
    });

    queues.set(
      file,
      next.catch(() => {
        // The writer receives the failure; later writes must still reach this file.
      }),
    );

    return next;
  };

  return {
    folder,
    read,
    update,
    readAll: async (): Promise<MemoryFiles> => ({
      soul: await read('soul'),
      memory: await read('memory'),
      user: await read('user'),
    }),
    name: (file: string) => place(file).name,
    limit: (file: string) => place(file).limit,
    path: (file: string) => place(file).path,
  };
};

export type MemoryStore = ReturnType<typeof createMemoryFiles>;
