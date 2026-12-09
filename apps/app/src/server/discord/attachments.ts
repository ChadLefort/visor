import { basename } from 'node:path';

import { readAccess } from '~/server/files/access';
import { accessTo } from '~/server/sandbox/rules';
import type { SandboxRule } from '~/server/sandbox/rules';

/** Discord's upload limit for a bot in a server without boosts. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const attachable = async (paths: string[], rules: readonly SandboxRule[]) => {
  const files = await Promise.all(
    paths.map(async (path) => {
      try {
        const bytes = await readAccess(path, MAX_FILE_BYTES, (target) => {
          if (accessTo(rules, target) === 'hidden') throw new Error('Private attachment.');
        });

        return [{ attachment: bytes, name: basename(path) }];
      } catch {
        return [];
      }
    }),
  );

  return files.flat();
};
