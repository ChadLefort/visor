import { TODO_ID } from '@visor/shared/todos/todo-list';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch } from '~/web/router/remembered-search';

// The route reads this before the page's own code loads, so it holds only the schema and how
// it's remembered.

const FILTERS = {
  /** Grouped by project; by when they're due without it. */
  group: param(z.literal('project')),
  state: param(z.enum(['not-started', 'in-progress', 'needs-you', 'finished'])),
  /** Projects by path, a ticket-linked todo counting under its ticket's project. */
  projects: listParam(z.string().check(z.minLength(1), z.maxLength(500))),
  /** Only the todos with no project and no ticket, which start a general chat. */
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
