import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  ALL_PROJECTS_MEMORY,
  entriesOf,
  fitsBudget,
  isProjectMemory,
  joinEntries,
  MemoryChangeSchema,
} from '@visor/shared/agents/memory';
import type { MemoryBudget, MemoryFiles, MemoryLimits } from '@visor/shared/agents/memory';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { errorCode, isMissing } from '@visor/shared/fs-errors';
import { parseRequest } from '@visor/shared/responses';

export const parseMemoryChange = (input: unknown) =>
  parseRequest(MemoryChangeSchema, input, 'Provide SOUL.md, MEMORY.md or USER.md.');

type MemoryFile = keyof MemoryFiles;

const NAMES: Record<MemoryFile, string> = {
  soul: 'SOUL.md',
  memory: 'MEMORY.md',
  user: 'USER.md',
};

type Place = { path: string; budget: MemoryBudget; name: string };

const isFile = (id: string): id is MemoryFile => Object.hasOwn(NAMES, id);

const projectDirectory = (project: string) => {
  const name =
    basename(project)
      .replaceAll(/[^\w-]+/g, '-')
      .replaceAll(/^-+|-+$/g, '') || 'project';

  return `${name}-${createHash('sha256').update(project).digest('hex').slice(0, 8)}`;
};

const placeOf = (directory: string, id: string): Place => {
  if (isFile(id)) {
    return { path: join(directory, NAMES[id]), budget: id, name: NAMES[id] };
  }

  if (id === ALL_PROJECTS_MEMORY) {
    return {
      path: join(directory, 'PROJECTS.md'),
      budget: 'project',
      name: 'PROJECTS.md',
    };
  }

  if (isProjectMemory(id)) {
    return {
      path: join(directory, 'projects', projectDirectory(id), 'MEMORY.md'),
      budget: 'project',
      name: `${basename(id)}'s memory`,
    };
  }

  throw new Error('No memory has that name.');
};

// Written atomically, so a crash never leaves half a file and a link a chat left isn't written through.
const writeMemoryFile = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  await writeFileAtomic(path, text.trim() ? `${text.trim()}\n` : '');
};

// oxlint-disable-next-line visor/comments
// Chats can change this directory, so a link is never followed: one to a secret would land in every prompt.
const readMemoryText = async (directory: string, file: string) => {
  try {
    const handle = await open(
      placeOf(directory, file).path,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );

    const text = (await handle.readFile('utf8').finally(() => handle.close())).trim();

    return file === 'soul' ? text : joinEntries(entriesOf(text));
  } catch (error) {
    // A missing file or a link that isn't followed holds nothing; any other failure means the
    // file has entries this can't see.
    if (isMissing(error) || errorCode(error) === 'ELOOP') return '';

    throw error;
  }
};

const limitOf = (limits: MemoryLimits, id: string, budget: MemoryBudget) =>
  (isProjectMemory(id) ? limits.projects[id] : undefined) ?? limits[budget];

export const createMemoryFiles = (directory: string, readLimits: () => Promise<MemoryLimits>) => {
  const place = (id: string) => placeOf(directory, id);

  const limit = async (id: string) => limitOf(await readLimits(), id, place(id).budget);

  const entryLimit = async () => (await readLimits()).entry;

  const checkEntry = async (text: string) => {
    const most = await entryLimit();

    if (text.trim().length > most) {
      throw new Error(`An entry holds up to ${most} characters; this is ${text.trim().length}.`);
    }
  };

  const readText = (file: string) => readMemoryText(directory, file);

  const read = (file: string) => readText(file).catch(() => '');

  // One change at a time per file, so chats saving at once never drop each other's entries.
  const queues = new Map<string, Promise<unknown>>();

  const update = (file: string, change: (text: string) => string) => {
    const next = (queues.get(file) ?? Promise.resolve()).then(async () => {
      const current = await readText(file);
      const text = change(current);
      const most = await limit(file);

      if (!fitsBudget({ next: text.length, current: current.length, limit: most })) {
        throw new Error(
          `${place(file).name} is limited to ${most} characters; this is ${text.length}. Merge or remove entries first.`,
        );
      }

      await writeMemoryFile(place(file).path, text);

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
    folder: directory,
    read,
    update,
    readAll: async (): Promise<MemoryFiles> => ({
      soul: await read('soul'),
      memory: await read('memory'),
      user: await read('user'),
    }),
    name: (file: string) => place(file).name,
    limit,
    entryLimit,
    checkEntry,
    path: (file: string) => place(file).path,
  };
};

export type MemoryStore = ReturnType<typeof createMemoryFiles>;
