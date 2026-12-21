import { basename } from 'node:path';

import { readAccess } from '~/server/files/access';
import type { FileReach } from '~/server/files/confinement';

/** Discord's upload limit for a bot in a server without boosts. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const attachable = async (paths: string[], reach: FileReach) => {
  const files = await Promise.all(
    paths.map(async (path) => {
      try {
        const bytes = await readAccess(path, MAX_FILE_BYTES, (target) => {
          const refusal = reach(target);

          if (refusal) throw new Error(refusal);
        });

        return [{ attachment: bytes, name: basename(path) }];
      } catch {
        return [];
      }
    }),
  );

  return files.flat();
};
