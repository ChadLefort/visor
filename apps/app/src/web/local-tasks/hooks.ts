import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  DeleteLocalTaskInput,
  EditLocalTaskInput,
  LocalTask,
  LocalTaskInput,
  StartLocalTaskInput,
} from '@visor/shared/tasks/local-tasks';
import type { Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { LocalTasksApp } from '@/server/local-tasks/route';
import { snapshotKey } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { writeAction } from '@/web/data/write-action';

type LocalTaskCommand =
  | { action: 'create'; input: LocalTaskInput }
  | { action: 'edit'; input: EditLocalTaskInput }
  | { action: 'start'; input: StartLocalTaskInput };

const tasks = hc<LocalTasksApp>('/api')['local-tasks'];

const localTaskWriteKey = (id: string) => ['local-task-write', id] as const;

const runCommand = async (id: string, command: LocalTaskCommand): Promise<LocalTask | Ticket> => {
  switch (command.action) {
    case 'create':
      return call(tasks.$post({ json: command.input }));
    case 'edit':
      return call(tasks[':id'].edit.$post({ param: { id }, json: command.input }));
    case 'start':
      return call(tasks[':id'].start.$post({ param: { id }, json: command.input }));
  }
};

export const useLocalTaskActions = (id = 'new') => {
  const client = useQueryClient();

  const mutation = useMutation({
    mutationKey: localTaskWriteKey(id),
    retry: false,
    mutationFn: (command: LocalTaskCommand) => runCommand(id, command),
    onSettled: () => {
      void refreshDashboard(client, { conversation: id, streamed: true });
    },
  });

  return { ...mutation, pending: mutation.isPending, submit: writeAction(mutation.mutateAsync) };
};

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
