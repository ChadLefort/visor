import { basename } from 'node:path';

import { messageFiles, UploadedFileSchema } from '@visor/shared/composer/uploads';
import * as z from 'zod/mini';

import type { Uploads } from '~/server/uploads/uploads';

import { answerOf } from './answers';
import type { Guest } from './guest';
import { vmFilesPath } from './paths';
import { createSavedMap } from './saved';

export type SentFiles = Pick<Uploads, 'file' | 'remove' | 'rename' | 'copy'>;

export const createVmFiles = (profile: string, uploads: SentFiles) => {
  const { entries, loaded, save } = createSavedMap(vmFilesPath(profile), z.array(z.string()));

  const keep = async (key: string, copies: ReadonlyMap<string, string>, shared: boolean) => {
    const kept: string[] = [];

    for (const [id, copy] of copies) {
      if (await (shared ? uploads.copy(id, copy) : uploads.rename(id, copy))) kept.push(copy);
      else if (!shared) await uploads.remove(id);
    }

    if (!kept.length) return;

    await loaded;
    entries.set(key, [...(entries.get(key) ?? []), ...kept]);
    await save();
  };

  return {
    there: async (guest: Guest, key: string, content: string, { shared = false } = {}) => {
      const copies = new Map<string, string>();
      let there = content;

      for (const { id, path } of messageFiles(content).files) {
        if (uploads.file(id) !== path) continue;

        const copy = z.parse(
          UploadedFileSchema,
          await answerOf(
            await guest.request(`/api/uploads?${new URLSearchParams({ name: basename(path) })}`, {
              method: 'POST',
              body: Bun.file(path),
            }),
          ),
        );

        there = there.replaceAll(path, () => copy.path);
        copies.set(id, copy.id);
      }

      return { content: there, sent: () => keep(key, copies, shared) };
    },
    forget: async (keys: readonly string[]) => {
      await loaded;

      const gone = keys.filter((key) => entries.has(key));

      if (!gone.length) return;

      for (const key of gone) {
        for (const id of entries.get(key) ?? []) await uploads.remove(id);

        entries.delete(key);
      }

      await save();
    },
  };
};

export type VmFiles = ReturnType<typeof createVmFiles>;
