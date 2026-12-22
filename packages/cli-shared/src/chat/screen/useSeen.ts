import { useBlur, useFocus } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CompletionViewResultSchema } from '@visor/shared/home/completion-views';
import { useEffect, useState } from 'react';

export const useSeen = (chat: Ticket | undefined) => {
  const { chats } = useApp();
  // oxlint-disable-next-line visor/comments -- not every terminal reports focus
  // A terminal that never says it lost focus counts as the window in front.
  const [inFront, setInFront] = useState(true);
  const key = chat?.key;
  const unseen = chat?.unseenCompletion && inFront ? chat.completion?.id : undefined;

  useFocus(() => setInFront(true));
  useBlur(() => setInFront(false));

  useEffect(() => {
    if (!key || !unseen) return;

    chats
      .post(API_PATHS.seen, { key, completion: unseen }, CompletionViewResultSchema)
      .catch(() => {});
  }, [chats, key, unseen]);
};
