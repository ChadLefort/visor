import { basename } from 'node:path';

import { messageFiles, UploadedFileSchema } from '@visor/shared/composer/uploads';
import * as z from 'zod/mini';

import type { Uploads } from '~/server/uploads/uploads';

import { answerOf } from './answers';
import type { Guest } from './guest';

export type SentFiles = Pick<Uploads, 'file' | 'remove'>;

export const filesThere = async (guest: Guest, content: string, uploads: SentFiles) => {
  const copied: string[] = [];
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
    copied.push(id);
  }

  return {
    content: there,
    sent: async () => {
      for (const id of copied) await uploads.remove(id);
    },
  };
};
