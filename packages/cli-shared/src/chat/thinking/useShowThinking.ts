import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { thinkingShownNotice } from '@visor/shared/composer/thinking-command';
import * as z from 'zod/mini';

import type { ChatBackend } from '../backend/client';
import { refreshConversation } from '../backend/live';

const SETTINGS = '/api/settings';

const SavedSchema = z.object({
  revision: z.number(),
  settings: z.looseObject({ showThinking: z.optional(z.boolean()) }),
});

const saveShown = async (chats: ChatBackend, on?: boolean) => {
  const { revision, settings } = await chats.get(SETTINGS, SavedSchema);
  const shown = on ?? settings.showThinking !== true;
  const next = { ...settings, showThinking: shown || undefined };

  await chats.put(SETTINGS, { revision, settings: next }, z.unknown());

  return shown;
};

export const useShowThinking = (key?: string) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { toast } = useToast();

  return async (on?: boolean) => {
    toast(thinkingShownNotice(await saveShown(chats, on)));

    if (key) await refreshConversation(chats, client, key);
  };
};
