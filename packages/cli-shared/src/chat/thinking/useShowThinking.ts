import { useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { thinkingShownNotice } from '@visor/shared/composer/thinking-command';

import { changeSettings } from '../backend/change-settings';
import { refreshConversation } from '../backend/live';

export const useShowThinking = (key?: string) => {
  const { chats } = useApp();
  const client = useQueryClient();
  const { toast } = useToast();

  return async (on?: boolean) => {
    const { showThinking } = await changeSettings(chats, client, (settings) => ({
      showThinking: (on ?? settings.showThinking !== true) || undefined,
    }));

    toast(thinkingShownNotice(showThinking === true));

    if (key) await refreshConversation(chats, client, key);
  };
};
