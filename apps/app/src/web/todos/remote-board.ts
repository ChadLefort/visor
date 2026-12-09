import type { Todo } from '@visor/shared/todos/todo-list';
import { todoWorkOn } from '@visor/shared/todos/todo-start';

import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

import { useInstanceName } from './start-hooks';

export const useRemoteBoard = (todo: Todo) => {
  const url = todoWorkOn(todo);
  const name = useInstanceName(url);
  const { open, unanswered } = useOpenOnInstance();

  if (!url || !name) return undefined;

  return { name, unanswered, open: () => open(name, () => switchInstance(url, '/todos', name)) };
};

export type RemoteBoard = NonNullable<ReturnType<typeof useRemoteBoard>>;
