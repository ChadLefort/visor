import type { Todo } from '@visor/shared/todos/todo-list';
import { useState } from 'react';

import { switchInstance } from '~/web/instances/useInstances';
import { useSettings } from '~/web/settings/useSettings';

export const useRemoteBoard = (todo: Todo) => {
  const settings = useSettings();
  const [unanswered, setUnanswered] = useState(false);
  const url = todo.workflow ? todo.workflowOn : undefined;

  if (!url) return undefined;

  const name =
    settings.data?.settings.instances?.find((instance) => instance.url === url)?.name ??
    new URL(url).host;

  const open = async () => {
    setUnanswered(false);
    setUnanswered(!(await switchInstance(url, '/todos', name).catch(() => false)));
  };

  return { name, open, unanswered };
};

export type RemoteBoard = NonNullable<ReturnType<typeof useRemoteBoard>>;
