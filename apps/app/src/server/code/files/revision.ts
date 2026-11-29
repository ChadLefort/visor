import { createHash } from 'node:crypto';

import { serialize } from '~/server/runtime/serialize';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const MAX_FILE_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`;

export const revisionOf = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 32);

/** Changes to one code folder run one at a time, so a save can't land between a read and a write. */
export const oneAtATime = <T>(folder: string, change: () => Promise<T>) =>
  serialize(`code-folder:${folder}`, change);
