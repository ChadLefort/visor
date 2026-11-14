import { createFileRoute } from '@tanstack/react-router';
import { TODO_ID } from '@visor/shared/todo-list';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { TodosPage } from '@/web/todos/TodosPage';

export const Route = createFileRoute('/_workspace/todos')({
  component: TodosPage,
  validateSearch: searchSchema({
    todo: param(z.string().check(z.regex(TODO_ID))),
  }),
});
