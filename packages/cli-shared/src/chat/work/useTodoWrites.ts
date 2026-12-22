import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withPlacedTodo } from '@visor/shared/todos/placed-todo';
import type { PlacedTodo } from '@visor/shared/todos/placed-todo';
import { completionWords } from '@visor/shared/todos/start-words';
import { todoDraft, todoInput } from '@visor/shared/todos/todo-draft';
import type { TodoDraft } from '@visor/shared/todos/todo-draft';
import type { Todo } from '@visor/shared/todos/todo-list';

import { todoActions } from '../backend/actions';
import { useDashboardCache } from '../backend/live';
import { answerKey } from '../backend/query-keys';
import { useRefreshPlanning } from '../planning/usePlanning';

type Write = { run: () => Promise<unknown>; undo?: () => void };

export const TODO_WRITES = { id: 'todos' };

export const useTodoCache = () => {
  const { read, update } = useDashboardCache();

  return {
    latest: (todo: Todo) => read()?.todos?.find(({ id }) => id === todo.id) ?? todo,
    place: (placed: PlacedTodo) =>
      update((dashboard) => withPlacedTodo(dashboard, placed, Date.now())),
  };
};

const useTodoWrite = () => {
  const { toast } = useToast();
  const client = useQueryClient();
  const refreshPlanning = useRefreshPlanning();

  return useMutation({
    scope: TODO_WRITES,
    mutationFn: ({ run }: Write) => run(),
    onError: (error, { undo }) => {
      undo?.();
      toast(errorMessage(error), 'error');
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: answerKey(API_PATHS.todoProgress) }),
        client.invalidateQueries({ queryKey: answerKey(API_PATHS.findTodos) }),
        refreshPlanning(),
      ]),
  }).mutate;
};

export const useTodoWrites = () => {
  const { chats } = useApp();
  const { toast } = useToast();
  const { latest, place } = useTodoCache();
  const actions = todoActions(chats);
  const mutate = useTodoWrite();

  return {
    add: (draft: TodoDraft, added: (todo: Todo) => void, undo: () => void) =>
      mutate({
        run: async () => {
          const todo = await actions.add(todoInput(draft));

          place({ id: todo.id, todo });
          added(todo);
        },
        undo,
      }),
    change: (todo: Todo, change: Partial<TodoDraft>, undo?: () => void) =>
      mutate({
        run: async () => {
          const before = latest(todo);
          const input = todoInput({ ...todoDraft(before), ...change });

          place({ id: todo.id, todo: await actions.edit(before, input), before });
        },
        undo,
      }),
    complete: (todo: Todo, completed: boolean) =>
      mutate({
        run: async () => {
          const before = latest(todo);
          const act = completed ? actions.complete : actions.reopen;

          place({ id: todo.id, todo: await act(before), before });
          toast(completionWords(before, completed), 'success');
        },
      }),
    remove: (todo: Todo) =>
      mutate({
        run: async () => {
          const before = latest(todo);

          await actions.remove(before);
          place({ id: todo.id, before });
        },
      }),
  };
};
