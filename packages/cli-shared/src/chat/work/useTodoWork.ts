import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { TodoWorkSchema } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import { mayWorkElsewhere, TODO_PROGRESS_POLL, todoWork } from '@visor/shared/todos/todo-start';
import * as z from 'zod/mini';

import { answerQuery } from '../backend/useRead';

const ProgressSchema = z.object({ items: z.record(z.string(), TodoWorkSchema) });

const useProgress = (path: string, wanted: boolean) => {
  const { chats } = useApp();

  return useQuery({
    ...answerQuery(chats, { path, schema: ProgressSchema }),
    enabled: wanted,
    ...TODO_PROGRESS_POLL,
  });
};

export const useTodoWork = (todos: readonly Todo[]) => {
  const here = useProgress(API_PATHS.todoProgress, todos.length > 0).data?.items;
  const linked = useProgress(API_PATHS.linkedTodoProgress, todos.some(mayWorkElsewhere));
  const there = linked.isError ? {} : linked.data?.items;

  return (todo: Todo) => todoWork(todo, { here, there });
};
