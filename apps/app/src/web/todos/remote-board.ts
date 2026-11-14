import type { Todo } from '@visor/shared/todo-list';
import { useState } from 'react';

import { switchInstance } from '@/web/instances/useInstances';
import { useSettings } from '@/web/settings/useSettings';

/**
 * The linked instance a synced to-do's Board task runs on, by the name the instance list gives it,
 * and a way to open its Board there signed in. Undefined while the task runs here.
 */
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
    setUnanswered(!(await switchInstance(url, '/board', name).catch(() => false)));
  };

  return { name, open, unanswered };
};

export type RemoteBoard = NonNullable<ReturnType<typeof useRemoteBoard>>;
