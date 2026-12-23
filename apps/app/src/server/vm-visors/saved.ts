import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import * as z from 'zod/mini';

const logger = getLogger(['visor', 'vm-visors']);

const readJson = async (path: string): Promise<unknown> => {
  try {
    return await Bun.file(path).json();
  } catch (error) {
    if (!isMissing(error)) logger.error('Couldn’t read {path}: {error}', { path, error });

    return {};
  }
};

export const readSaved = async <T>(path: string, schema: z.ZodMiniType<T>) => {
  const entries: [name: string, entry: T][] = [];

  for (const [name, value] of Object.entries((await readJson(path)) ?? {})) {
    const entry = schema.safeParse(value);

    if (entry.success) entries.push([name, entry.data]);
    else logger.warning('Dropped {name} from {path}, which can’t be read.', { name, path });
  }

  return entries;
};

export const writeSaved = async (path: string, saved: unknown) => {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFileAtomic(path, JSON.stringify(saved));
};

export const createSavedMap = <T>(path: string, schema: z.ZodMiniType<T>) => {
  const entries = new Map<string, T>();

  const loaded = readSaved(path, schema).then((saved) => {
    for (const [key, entry] of saved) entries.set(key, entry);
  });

  let saving = Promise.resolve();

  const save = () =>
    (saving = saving
      .catch(() => undefined)
      .then(() =>
        writeSaved(
          path,
          Object.fromEntries([...entries].map(([key, entry]) => [key, z.encode(schema, entry)])),
        ),
      ));

  return { entries, loaded, save };
};
