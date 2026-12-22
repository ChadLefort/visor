import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { TodoSchema } from '@visor/shared/todos/todo-list';
import * as z from 'zod/mini';

import { useTodos } from '../backend/live';
import { useReadQuery } from '../backend/useRead';

const FoundSchema = z.object({ items: z.array(TodoSchema) });

export const useTodo = (id: string) => {
  const carried = useTodos().find((todo) => todo.id === id);

  const { data, error, isPending } = useReadQuery({
    path: withQuery(API_PATHS.findTodos, { ids: id }),
    schema: FoundSchema,
    wanted: !carried,
  });

  return {
    todo: carried ?? data?.items[0],
    empty: isPending ? 'Reading the todo...' : (error?.message ?? 'This todo was deleted.'),
  };
};
