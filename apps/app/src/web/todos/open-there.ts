import { useState } from 'react';

import { switchInstance } from '@/web/instances/useInstances';

import { conversationPath } from './todo-start';

/** Opens a conversation on another linked instance, and says when that instance doesn't answer. */
export const useOpenThere = () => {
  const [unanswered, setUnanswered] = useState<string>();

  const open = async (url: string, key: string, name: string) => {
    setUnanswered(undefined);

    if (!(await switchInstance(url, conversationPath(key), name).catch(() => false)))
      setUnanswered(name);
  };

  return { open, unanswered };
};
