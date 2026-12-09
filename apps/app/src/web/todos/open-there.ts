import { switchInstance } from '~/web/instances/useInstances';

import { conversationPath } from './todo-start';

export const openThere = (url: string, key: string, name: string) =>
  switchInstance(url, conversationPath(key), name).catch(() => false);
