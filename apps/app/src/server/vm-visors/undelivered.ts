import * as z from 'zod/mini';

import { vmUndeliveredPath } from './paths';
import { createSavedMap } from './saved';

const UndeliveredSchema = z.object({ requestId: z.string(), reason: z.string() });

export type Undelivered = z.infer<typeof UndeliveredSchema>;

export const createUndelivered = (profile: string) => {
  const { entries, loaded, save } = createSavedMap(
    vmUndeliveredPath(profile),
    z.array(UndeliveredSchema),
  );

  return {
    of: async (key: string): Promise<readonly Undelivered[]> => {
      await loaded;

      return entries.get(key) ?? [];
    },
    add: async (key: string, message: Undelivered) => {
      await loaded;

      const known = entries.get(key) ?? [];

      if (known.some(({ requestId }) => requestId === message.requestId)) return;

      entries.set(key, [...known, message]);
      await save();
    },
    forget: async (keys: readonly string[]) => {
      await loaded;

      const gone = keys.filter((key) => entries.delete(key));

      if (gone.length) await save();
    },
  };
};

export type UndeliveredMessages = ReturnType<typeof createUndelivered>;
