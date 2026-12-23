import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { cp, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { messageFiles, UPLOAD_ID } from '@visor/shared/composer/uploads';
import type { TerminalUploads, UploadedFile } from '@visor/shared/composer/uploads';
import { RequestError } from '@visor/shared/responses';

type Upload = { name: string; body: BodyInit | null; terminal?: boolean };

const safeName = (name: string) => {
  const plain = basename(name.replaceAll('\\', '/'))
    .replaceAll(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 200);

  return plain && plain !== '.' && plain !== '..' ? plain : 'file';
};

export const createUploads = (directory: string) => {
  const terminals = join(directory, 'terminal');

  return {
    save: async ({ name, body, terminal }: Upload): Promise<UploadedFile> => {
      const id = randomUUID().replaceAll('-', '');
      const path = join(terminal ? terminals : directory, id, safeName(name));

      await mkdir(dirname(path), { recursive: true });

      const size = await Bun.write(path, new Response(body)).catch(async (error: unknown) => {
        await rm(dirname(path), { recursive: true, force: true });

        throw error;
      });

      if (!size) {
        await rm(dirname(path), { recursive: true, force: true });

        throw new RequestError('invalid-request', 'That file is empty.');
      }

      return { id, name: basename(path), size, path };
    },
    file: (id: string) => {
      if (!UPLOAD_ID.test(id)) return undefined;

      try {
        const [name] = readdirSync(join(directory, id));

        return name ? join(directory, id, name) : undefined;
      } catch {
        return undefined;
      }
    },
    remove: async (id: string) => {
      if (UPLOAD_ID.test(id)) await rm(join(directory, id), { recursive: true, force: true });
    },
    // oxlint-disable-next-line visor/comments -- renaming a directory onto one with files in it fails on every platform
    // Renaming onto another upload fails, so no file is lost to a name that's taken.
    rename: async (id: string, to: string) =>
      UPLOAD_ID.test(id) &&
      UPLOAD_ID.test(to) &&
      (await rename(join(directory, id), join(directory, to)).then(
        () => true,
        () => false,
      )),
    copy: async (id: string, to: string) =>
      UPLOAD_ID.test(id) &&
      UPLOAD_ID.test(to) &&
      (await cp(join(directory, id), join(directory, to), {
        recursive: true,
        force: false,
        errorOnExist: true,
      }).then(
        () => true,
        () => false,
      )),
    terminalUsage: async (): Promise<TerminalUploads> => {
      const files = await readdir(terminals, { recursive: true, withFileTypes: true }).catch(
        () => [],
      );

      const sizes = await Promise.all(
        files
          .filter((entry) => entry.isFile())
          .map(async (entry) => (await stat(join(entry.parentPath, entry.name))).size),
      );

      return { files: sizes.length, bytes: sizes.reduce((sum, size) => sum + size, 0) };
    },
    clearTerminals: () => rm(terminals, { recursive: true, force: true }),
  };
};

export type Uploads = ReturnType<typeof createUploads>;

export const removeMessageUploads = async (
  uploads: Uploads,
  messages: readonly { role: string; text: string }[],
) => {
  for (const message of messages) {
    if (message.role === 'user') {
      for (const file of messageFiles(message.text).files) await uploads.remove(file.id);
    }
  }
};
