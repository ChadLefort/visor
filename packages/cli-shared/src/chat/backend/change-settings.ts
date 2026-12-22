import type { QueryClient } from '@tanstack/react-query';
import { API_PATHS } from '@visor/shared/api/api-paths';
import * as z from 'zod/mini';

import type { ChatBackend } from './client';
import { answerKey } from './query-keys';

const SavedSchema = z.object({
  revision: z.number(),
  settings: z.record(z.string(), z.unknown()),
});

type Settings = z.infer<typeof SavedSchema>['settings'];

export const changeSettings = async (
  chats: ChatBackend,
  client: QueryClient,
  change: (settings: Settings) => Settings,
) => {
  const { revision, settings } = await chats.get(API_PATHS.settings, SavedSchema);
  const next = { ...settings, ...change(settings) };

  await chats.put(API_PATHS.settings, { revision, settings: next }, z.unknown());
  await client.invalidateQueries({ queryKey: answerKey(API_PATHS.settings) });

  return next;
};
