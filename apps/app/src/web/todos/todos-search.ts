import { TODO_ID } from '@visor/shared/todos/todo-list';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch } from '~/web/router/remembered-search';

// The route reads this before the page's own code loads, so it holds only the schema and how
// it's remembered.

const FILTERS = {
  group: param(z.literal('project')),
  state: param(z.enum(['not-started', 'in-progress', 'needs-you', 'finished'])),
  projects: listParam(z.string().check(z.minLength(1), z.maxLength(500))),
  show: param(z.literal('general')),
  q: param(z.string().check(z.minLength(1), z.maxLength(200))),
};

const TodoFiltersSchema = searchSchema(FILTERS);

export const TodosSearchSchema = searchSchema({
  ...FILTERS,
  todo: param(z.string().check(z.regex(TODO_ID))),
});

export type TodosSearch = z.infer<typeof TodosSearchSchema>;

export const rememberTodoFilters = rememberSearch('/todos', TodoFiltersSchema);
