import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isWebOrigin } from '@visor/shared/wire';
import * as z from 'zod/mini';

const FILE = 'desktop-windows.json';

const SavedSchema = z.object({
  connect: z.catch(
    z.optional(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('distro'), name: z.string() }),
        z.object({
          kind: z.literal('visor'),
          url: z.string().check(z.refine((url) => isWebOrigin(url))),
        }),
      ]),
    ),
    undefined,
  ),
  wslInstalledAt: z.catch(z.optional(z.number()), undefined),
});

type Saved = z.infer<typeof SavedSchema>;

export const savedChoice = (root: string) => {
  const file = join(root, FILE);

  return {
    read: async (): Promise<Saved> => {
      try {
        return SavedSchema.parse(await Bun.file(file).json());
      } catch {
        return {};
      }
    },
    write: (saved: Saved) => writeFileAtomic(file, `${JSON.stringify(saved)}\n`),
  };
};

export type SavedChoice = ReturnType<typeof savedChoice>;
