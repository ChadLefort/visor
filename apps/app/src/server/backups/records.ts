import { chmod, rename, writeFile } from 'node:fs/promises';

import { readOwnedJson } from '@visor/shared/owned-json.node';
import * as z from 'zod/mini';

/** A small JSON file Visor wrote, or undefined when it's missing, unreadable or not that shape. */
export const readRecord = <T extends z.ZodMiniType>(path: string, schema: T) => {
  try {
    const parsed = z.safeParse(schema, readOwnedJson(path, `${path} is unreadable.`, 65_536));

    return parsed.success ? parsed.data : undefined;
  } catch {
    // A file another hand changed is ignored like a missing one; Visor writes it again.

    return undefined;
  }
};

/** Writes `value` as JSON only this user can read, whole or not at all. */
export const writeRecord = async (path: string, value: unknown) => {
  const temporary = `${path}.writing`;

  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, path);
};
