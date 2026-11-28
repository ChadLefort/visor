import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DeleteLocalTaskInput } from '@visor/shared/tasks/local-tasks';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { LocalTasksApp } from '~/server/local-tasks/route';
import { snapshotKey } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';

const tasks = hc<LocalTasksApp>('/api')['local-tasks'];

const localTaskWriteKey = (id: string) => ['local-task-write', id] as const;

export const deleteLocalTask = (id: string, input: DeleteLocalTaskInput) =>
  call(tasks[':id'].delete.$post({ param: { id }, json: input }));

export const useDeleteLocalTask = (id: string, onDeleted?: (id: string) => void) => {
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey: localTaskWriteKey(id),
    retry: false,
    mutationFn: (input: DeleteLocalTaskInput) => deleteLocalTask(id, input),
    onSuccess: () => {
      client.removeQueries({ queryKey: snapshotKey(id) });
      onDeleted?.(id);
    },
    onSettled: () => {
      void refreshDashboard(client, { streamed: true });
    },
  });

  return {
    ...mutation,
    pending: mutation.isPending,
  };
};
