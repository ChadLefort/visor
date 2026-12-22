import { useEffect } from 'react';

import { answerKey } from '../screen/drafts';
import { useChatStore } from '../screen/store';

export const useAnswerDrafts = (chat: string, question?: string) => {
  const store = useChatStore();

  useEffect(
    () => store.getState().dropAnswers(chat, question && answerKey(chat, question)),
    [store, chat, question],
  );
};
