import { createHash } from 'node:crypto';

import { serialize } from '~/server/runtime/serialize';

export const revisionOf = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex').slice(0, 32);

export const oneAtATime = <T>(directory: string, change: () => Promise<T>) =>
  serialize(`code-folder:${directory}`, change);
