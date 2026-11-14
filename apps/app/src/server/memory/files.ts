import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { entriesOf, joinEntries, MemoryChangeSchema, type MemoryFiles } from '@visor/shared/memory';
import { parseRequest } from '@visor/shared/responses';

import { writeFileAtomic } from '@/server/files/write-atomic';

/** The memory files cap what goes into every prompt, the same budget Hermes uses. */
export const MEMORY_LIMITS = { memory: 2200, user: 1375, soul: 8000 } as const;

export const parseMemoryChange = (input: unknown) =>
  parseRequest(MemoryChangeSchema, input, 'Provide SOUL.md, MEMORY.md or USER.md.');

export type MemoryFile = keyof typeof MEMORY_LIMITS;

const NAMES: Record<MemoryFile, string> = {
  soul: 'SOUL.md',
  memory: 'MEMORY.md',
  user: 'USER.md',
};

// Written atomically, so a crash never leaves half a file and a link a chat left isn't written through.
const writeMemoryFile = async (folder: string, file: MemoryFile, text: string) => {
  if (text.length > MEMORY_LIMITS[file])
    throw new Error(
      `${NAMES[file]} is limited to ${MEMORY_LIMITS[file]} characters; this is ${text.length}.`,
    );

  await mkdir(folder, { recursive: true, mode: 0o700 });

  await writeFileAtomic(join(folder, NAMES[file]), text.trim() ? `${text.trim()}\n` : '');
};

export const createMemoryFiles = (folder: string) => {
  const path = (file: MemoryFile) => join(folder, NAMES[file]);

  // The memory files read as their entries. Chats can change this folder, so a link is never
  // followed: one to a secret would put it in every prompt.
  const readText = async (file: MemoryFile) => {
    try {
      const handle = await open(path(file), constants.O_RDONLY | constants.O_NOFOLLOW);
      const text = (await handle.readFile('utf8').finally(() => handle.close())).trim();

      return file === 'soul' ? text : joinEntries(entriesOf(text));
    } catch (error) {
      // A missing file or a link that isn't followed holds nothing; any other failure means the
      // file has entries this can't see.
      if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ELOOP') return '';

      throw error;
    }
  };

  // Unreadable memory is omitted from the agent's context.
  const read = (file: MemoryFile) => readText(file).catch(() => '');

  const write = (file: MemoryFile, text: string) => writeMemoryFile(folder, file, text);

  // One change at a time per file, so chats saving at once never drop each other's entries.
  const queues = new Map<MemoryFile, Promise<unknown>>();

  const update = (file: MemoryFile, change: (text: string) => string) => {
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
    name: (file: MemoryFile) => NAMES[file],
  };
};

export type MemoryStore = ReturnType<typeof createMemoryFiles>;
