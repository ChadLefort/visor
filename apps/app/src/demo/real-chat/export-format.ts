import { chmod, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import type { EntryRecord } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

const RealChatSchema = z.object({
  name: z.string().check(z.regex(/^[a-z0-9][a-z0-9-]*$/)),
  entries: z.array(
    z.object({
      kind: z.string(),
      data: z.optional(z.json()),
      model: z.optional(z.array(z.looseObject({ role: z.string() }))),
    }),
  ),
});

const REAL_CHAT_FILE = 'chat.json';

export const realChatDirectory = (chat: string) =>
  chat.includes('/')
    ? resolve(chat)
    : join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'visor-bench', chat);

export const readRealChat = async (directory: string) =>
  RealChatSchema.parse(await Bun.file(join(directory, REAL_CHAT_FILE)).json());

export const writeRealChat = async (
  directory: string,
  name: string,
  entries: readonly EntryRecord[],
) => {
  const file = join(directory, REAL_CHAT_FILE);

  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  await Bun.write(
    file,
    JSON.stringify(
      RealChatSchema.parse({
        name,
        entries: entries.map(({ kind, data, model }) => ({ kind, data, model })),
      }),
    ),
  );
  await chmod(file, 0o600);
};

export const realChatTitle = (name: string) => `Real chat: ${name}`;

export const REAL_CHAT_END = 'This bench copy of the chat ends here.';
