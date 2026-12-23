import { useApp } from '@visor/cli-shared/app/context';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { SentTo } from '@visor/shared/comment-threads/sent-comments';

import { conversationActions } from '../backend/actions';
import { outgoing } from '../screen/outgoing';
import { useChatStore } from '../screen/store';

export const useSendComments = (folder: string | undefined) => {
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();

  return (to: SentTo, note = '') => {
    const letter = outgoing(store, to.key, { text: note, carries: 'comments' });

    run(async () => {
      await conversationActions(chats, to.key).send(letter.take());
      store.getState().markSent(folder, letter.carried(), to);
    }, letter.giveBack);
  };
};
