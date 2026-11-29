import { useState } from 'react';

import { switchInstance } from '~/web/instances/useInstances';

import { conversationPath } from './todo-start';

export const openThere = (url: string, key: string, name: string) =>
  switchInstance(url, conversationPath(key), name).catch(() => false);

export const useOpenThere = () => {
  const [unanswered, setUnanswered] = useState<string>();

  const open = async (url: string, key: string, name: string) => {
    setUnanswered(undefined);

    if (!(await openThere(url, key, name))) setUnanswered(name);
  };

  return { open, unanswered };
};
