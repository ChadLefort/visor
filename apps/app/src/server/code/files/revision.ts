import { createHash } from 'node:crypto';

import { serialize } from '~/server/runtime/serialize';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export const MAX_FILE_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`;

export const revisionOf = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 32);

export const oneAtATime = <T>(directory: string, change: () => Promise<T>) =>
  serialize(`code-folder:${directory}`, change);
