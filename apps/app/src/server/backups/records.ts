import { readOwnedJson } from '@visor/shared/owned-json.node';
import * as z from 'zod/mini';

import { writeFileAtomic } from '../files/write-atomic';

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

export const writeRecord = (path: string, value: unknown) =>
  writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
