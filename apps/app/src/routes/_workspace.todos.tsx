import { createFileRoute } from '@tanstack/react-router';

import { rememberTodoFilters, TodosSearchSchema } from '@/web/todos/todos-search';
import { TodosPage } from '@/web/todos/TodosPage';

export const Route = createFileRoute('/_workspace/todos')({
  component: TodosPage,
  validateSearch: TodosSearchSchema,
  beforeLoad: rememberTodoFilters,
});
