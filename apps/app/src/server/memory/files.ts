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
import { parseRequest, RequestError } from '@visor/shared/responses';

import { withChange } from './entry-change';
import type { EntryChange } from './entry-change';

export const parseMemoryChange = (input: unknown) =>
  parseRequest(MemoryChangeSchema, input, 'Provide SOUL.md, MEMORY.md or USER.md.');

type MemoryFile = keyof MemoryFiles;

const NAMES: Record<MemoryFile, string> = {
  soul: 'SOUL.md',
  memory: 'MEMORY.md',
  user: 'USER.md',
};

type Place = { file: string; budget: MemoryBudget; name: string };

const isFile = (id: string): id is MemoryFile => Object.hasOwn(NAMES, id);

const projectDirectory = (project: string) => {
  const name =
    basename(project)
      .replaceAll(/[^\w-]+/g, '-')
      .replaceAll(/^-+|-+$/g, '') || 'project';

  return `${name}-${createHash('sha256').update(project).digest('hex').slice(0, 8)}`;
};

const placeOf = (id: string): Place => {
  if (isFile(id)) return { file: NAMES[id], budget: id, name: NAMES[id] };

  if (id === ALL_PROJECTS_MEMORY) {
    return { file: 'PROJECTS.md', budget: 'project', name: 'PROJECTS.md' };
  }

  if (isProjectMemory(id)) {
    return {
      file: join('projects', projectDirectory(id), 'MEMORY.md'),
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
      join(directory, placeOf(file).file),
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

export const createMemoryRules = (readLimits: () => Promise<MemoryLimits>) => {
  const name = (id: string) => placeOf(id).name;

  const limit = async (id: string) => limitOf(await readLimits(), id, placeOf(id).budget);

  const entryLimit = async () => (await readLimits()).entry;

  const checkEntry = async (text: string) => {
    const most = await entryLimit();

    if (text.trim().length > most) {
      throw new RequestError(
        'invalid-request',
        `An entry holds up to ${most} characters; this is ${text.trim().length}.`,
      );
    }
  };

  const checkFits = (id: string, sizes: Parameters<typeof fitsBudget>[0]) => {
    if (fitsBudget(sizes)) return;

    throw new RequestError(
      'invalid-request',
      `${name(id)} is limited to ${sizes.limit} characters; this is ${sizes.next}. Merge or remove entries first.`,
    );
  };

  return { name, limit, entryLimit, checkEntry, checkFits };
};

export const createMemoryFiles = (directory: string, readLimits: () => Promise<MemoryLimits>) => {
  const { checkFits, ...rules } = createMemoryRules(readLimits);
  const listeners = new Set<() => void>();
  const path = (file: string) => join(directory, placeOf(file).file);

  const readText = (file: string) => readMemoryText(directory, file);

  const read = (file: string) => readText(file).catch(() => '');

  // One change at a time per file, so chats saving at once never drop each other's entries.
  const queues = new Map<string, Promise<unknown>>();

  const update = (file: string, change: (text: string) => string) => {
    const next = (queues.get(file) ?? Promise.resolve()).then(async () => {
      const current = await readText(file);
      const text = change(current);

      checkFits(file, {
        next: text.length,
        current: current.length,
        limit: await rules.limit(file),
      });

      await writeMemoryFile(path(file), text);

      if (text !== current) for (const listener of listeners) listener();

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
    ...rules,
    folder: directory,
    read,
    update,
    change: (file: string, decide: (entries: string[]) => EntryChange) =>
      update(file, (text) => {
        const entries = entriesOf(text);

        return joinEntries(withChange(entries, decide(entries)));
      }),
    watch: (changed: () => void) => {
      listeners.add(changed);

      return () => {
        listeners.delete(changed);
      };
    },
    readAll: async (): Promise<MemoryFiles> => ({
      soul: await read('soul'),
      memory: await read('memory'),
      user: await read('user'),
    }),
    path,
  };
};

export type MemoryStore = ReturnType<typeof createMemoryFiles>;
