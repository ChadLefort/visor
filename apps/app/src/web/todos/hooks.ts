import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { withChat } from '@visor/shared/todos/planning-links';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';
import type { TodoEdit, TodoMove, TodoRevision } from '@visor/shared/todos/todo-requests';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { TodosApp } from '~/server/todos/route';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard, updateDashboard } from '~/web/data/update-dashboard';
import { writeAction } from '~/web/data/write-action';
import { invalidatePlanning } from '~/web/planning/queries';

import { cachedTodo, placeTodo } from './data';
import { placeProgress, refreshTodoProgress, startsUnstarted } from './progress-cache';
import { reorder } from './reorder';

type TodoCommand =
  | { action: 'create'; input: TodoInput }
  | { action: 'edit'; input: TodoEdit }
  | { action: 'complete'; input: TodoRevision }
  | { action: 'reopen'; input: TodoRevision };

const todos = hc<TodosApp>('/api').todos;

const todoWriteKey = (id: string) => ['todo-write', id] as const;

const runCommand = (id: string, command: TodoCommand): Promise<Todo> => {
  switch (command.action) {
    case 'create':
      return call(todos.$post({ json: command.input }));
    case 'edit':
      return call(todos[':id'].edit.$post({ param: { id }, json: command.input }));
    case 'complete':
      return call(todos[':id'].complete.$post({ param: { id }, json: command.input }));
    case 'reopen':
      return call(todos[':id'].reopen.$post({ param: { id }, json: command.input }));
  }
};

export const linkTodoChat = (todo: Todo, key: string, set: boolean): Promise<Todo> => {
  const {
    id,
    completedAt: _completedAt,
    workflow: _workflow,
    workflowOn: _workflowOn,
    series: _series,
    started: _started,
    asked: _asked,
    ownerWrote: _ownerWrote,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...fields
  } = todo;

  return call(
    todos[':id'].edit.$post({
      param: { id },
      json: { ...fields, conversationKeys: withChat(todo.conversationKeys, key, set) },
    }),
  );
};

const useSettled = () => {
  const client = useQueryClient();

  // A todo's links and instance say where its work is, so every change reads that again too.
  return () => {
    void refreshDashboard(client, { streamed: true });
    void refreshTodoProgress(client);

    return invalidatePlanning(client);
  };
};

export const useTodoActions = (id = 'new') => {
  const client = useQueryClient();
  const settled = useSettled();

  const mutation = useMutation({
    mutationKey: todoWriteKey(id),
    retry: false,
    mutationFn: (command: TodoCommand & { id?: string }) => runCommand(command.id ?? id, command),
    onSuccess: (todo, command) => {
      const before =
        command.action === 'create'
          ? undefined
          : cachedTodo(client, client.getQueryData<Dashboard>(DASHBOARD_KEY), todo.id);

      placeTodo(client, { id: todo.id, todo, before });

      if (command.action === 'create') startsUnstarted(client, todo);
    },
    onSettled: settled,
  });

  return { ...mutation, pending: mutation.isPending, submit: writeAction(mutation.mutateAsync) };
};

type CompletionReports = {
  onChanged?: (todo: Todo) => void;
  onStatus: (message: string) => void;
};

export const useTodoCompletion = ({ onChanged, onStatus }: CompletionReports) => {
  const actions = useTodoActions();

  const change = (todo: Todo, completed: boolean) => {
    if (actions.pending) return;

    onStatus('');
    actions.mutate(
      {
        id: todo.id,
        action: completed ? 'complete' : 'reopen',
        input: { revision: todo.revision },
      },
      {
        onSuccess: (result) => {
          onChanged?.(result);
          onStatus(
            completed && todo.repeat
              ? 'Occurrence completed. The next one is added.'
              : completed
                ? 'Todo completed.'
                : 'Todo reopened.',
          );
        },
        onError: (error) =>
          toast.error(`Couldn't ${completed ? 'complete' : 'reopen'} ${todo.title}`, { error }),
      },
    );
  };

  return { change, pending: actions.pending };
};

export const useDeleteTodo = (id: string, onDeleted?: (id: string) => void) => {
  const client = useQueryClient();
  const settled = useSettled();

  const mutation = useMutation({
    mutationKey: todoWriteKey(id),
    retry: false,
    mutationFn: (input: TodoRevision) =>
      call(todos[':id'].delete.$post({ param: { id }, json: input })),
    onSuccess: () => {
      const before = cachedTodo(client, client.getQueryData<Dashboard>(DASHBOARD_KEY), id);

      placeTodo(client, { id, before });
      onDeleted?.(id);
    },
    onSettled: settled,
  });

  return {
    ...mutation,
    pending: mutation.isPending,
  };
};

export const useStartTodoWorkflow = (id: string) => {
  const client = useQueryClient();
  const settled = useSettled();

  const mutation = useMutation({
    mutationKey: todoWriteKey(id),
    retry: false,
    mutationFn: (input: TodoRevision) =>
      call(todos[':id'].start.$post({ param: { id }, json: { ...input, action: 'run' } })),
    onSuccess: ({ todo, progress }) => {
      placeTodo(client, { id: todo.id, todo, before: todo });
      placeProgress(client, todo.id, progress);
    },
    // No Try again: starting is work, and the press is still there.
    onError: (error) => toast.error("Couldn't start the todo", { error }),
    onSettled: settled,
  });

  return mutation;
};

export const useMoveTodo = () => {
  const client = useQueryClient();
  const settled = useSettled();

  const reordered = (list: Todo[]) =>
    updateDashboard(client, (dashboard) => ({ ...dashboard, todos: list }));

  const mutation = useMutation({
    mutationKey: ['todo-move'],
    retry: false,
    mutationFn: ({ id, ...input }: TodoMove & { id: string }) =>
      call(todos[':id'].move.$post({ param: { id }, json: input })),
    onMutate: ({ id, beforeId }) => {
      const list = client.getQueryData<Dashboard>(DASHBOARD_KEY)?.todos;

      if (list) reordered(reorder(list, id, beforeId));
    },
    onSuccess: reordered,
    // Reading the list again puts the todo back where it was.
    onError: (error) => toast.error("Couldn't move the todo", { error }),
    onSettled: settled,
  });

  return {
    pending: mutation.isPending,
    move: (id: string, beforeId: string | null) => mutation.mutate({ id, beforeId }),
  };
};
