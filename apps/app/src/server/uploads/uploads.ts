import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { WorkflowControlError } from '@visor/shared/responses';
import {
  MAX_UPLOAD_BYTES,
  messageFiles,
  type Upload,
  UPLOAD_ID,
  type UploadedFile,
} from '@visor/shared/uploads';

export const UPLOAD_ERROR = 'Attach a file up to 25 MB.';

// Just a file name: no folders, control characters or names that mean a folder.
const safeName = (name: string) => {
  const plain = basename(name.replaceAll('\\', '/'))
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 200);

  return plain && plain !== '.' && plain !== '..' ? plain : 'file';
};

/**
 * Files attached to messages, each in a folder named for its id so names never collide. Visor reads
 * them where they are, from the path its message lists.
 */
export const createUploads = (folder: string) => ({
  save: async ({ name, data }: Upload): Promise<UploadedFile> => {
    const bytes = Buffer.from(data, 'base64');

    if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES)
      throw new WorkflowControlError('invalid-request', UPLOAD_ERROR);

    const id = randomUUID().replaceAll('-', '');
    const path = join(folder, id, safeName(name));

    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, bytes);

    return { id, name: basename(path), size: bytes.length, path };
  },
  file: (id: string) => {
    if (!UPLOAD_ID.test(id)) return undefined;

    try {
      const [name] = readdirSync(join(folder, id));

      return name ? join(folder, id, name) : undefined;
    } catch {
      // A missing or unreadable upload has no file to serve.

      return undefined;
    }
  },
  remove: async (id: string) => {
    if (UPLOAD_ID.test(id)) await rm(join(folder, id), { recursive: true, force: true });
  },
});

export type Uploads = ReturnType<typeof createUploads>;

/** Removes the files a conversation's messages carried, once the conversation goes. */
export const removeMessageUploads = async (
  uploads: Uploads,
  messages: readonly { role: string; text: string }[],
) => {
  for (const message of messages)
    if (message.role === 'user')
      for (const file of messageFiles(message.text).files) await uploads.remove(file.id);
};
