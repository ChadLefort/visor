import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CompletionViewResultSchema } from '@visor/shared/home/completion-views';
import { useEffect } from 'react';

export const useSeen = (chat: Ticket | undefined, inFront: boolean) => {
  const { chats } = useApp();
  const key = chat?.key;
  const unseen = chat?.unseenCompletion && inFront ? chat.completion?.id : undefined;

  useEffect(() => {
    if (!key || !unseen) return;

    chats
      .post(API_PATHS.seen, { key, completion: unseen }, CompletionViewResultSchema)
      .catch(() => {});
  }, [chats, key, unseen]);
};
