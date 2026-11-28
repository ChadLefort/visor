import { createHash } from 'node:crypto';

import { serialize } from '~/server/runtime/serialize';

/** The largest file the editor opens or saves. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** The limit as the messages about it say it. */
export const MAX_FILE_SIZE = `${MAX_FILE_BYTES / 1024 / 1024} MB`;

/** What a save names to say which contents it replaces. */
export const revisionOf = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 32);

/** Changes to one code folder run one at a time, so a save can't land between a read and a write. */
export const oneAtATime = <T>(folder: string, change: () => Promise<T>) =>
  serialize(`code-folder:${folder}`, change);
