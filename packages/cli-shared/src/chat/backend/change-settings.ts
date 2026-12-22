import * as z from 'zod/mini';

import type { ChatBackend } from './client';

export const SETTINGS_PATH = '/api/settings';

const SavedSchema = z.object({
  revision: z.number(),
  settings: z.record(z.string(), z.unknown()),
});

type Settings = z.infer<typeof SavedSchema>['settings'];

export const changeSettings = async (
  chats: ChatBackend,
  change: (settings: Settings) => Settings,
) => {
  const { revision, settings } = await chats.get(SETTINGS_PATH, SavedSchema);
  const next = { ...settings, ...change(settings) };

  await chats.put(SETTINGS_PATH, { revision, settings: next }, z.unknown());

  return next;
};
