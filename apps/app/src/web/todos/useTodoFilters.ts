import { useNavigate, useSearch } from '@tanstack/react-router';
import { listOf, listValue } from '@visor/ui/search-params';

import { useTypedFilter } from '@/web/shared/filters/useTypedFilter';

import type { TodoFilters, WorkState } from './todo-filters';
import type { TodosSearch } from './todos-search';

/** The search field's id, where focus goes once Clear has gone. */
export const TODO_SEARCH = 'todos-search';

const CLEARED = { state: undefined, projects: undefined, show: undefined, q: undefined };

/**
 * The page's grouping and filters, kept in the address, which the route remembers. Search shows
 * what's typed at once while the address follows.
 */
export const useTodoFilters = () => {
  const search = useSearch({ from: '/_workspace/todos' });
  const navigate = useNavigate({ from: '/todos' });

  const change = (next: Partial<TodosSearch>) => {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  };

  const typed = useTypedFilter(search.q ?? '', (q) => change({ q: q || undefined }));
  const general = search.show === 'general';

  const filters: TodoFilters = {
    state: search.state,
    show: search.show,
    q: typed.text,
    projects: general ? [] : listOf(search.projects),
  };

  return {
    filters,
    byProject: search.group === 'project',
    setGroup: (group: 'when' | 'project') =>
      change({ group: group === 'project' ? group : undefined }),
    setState: (state?: WorkState) => change({ state }),
    // General and project picks are alternatives: choosing one lets the other go.
    setProjects: (projects: string[]) => change({ projects: listValue(projects), show: undefined }),
    setGeneral: (on: boolean) => change({ show: on ? 'general' : undefined, projects: undefined }),
    search: typed.change,
    // Both clear the search, so whichever lands last leaves it clear. Clear itself goes away, so
    // focus goes to the search.
    clear: () => {
      typed.change('');
      change(CLEARED);
      document.getElementById(TODO_SEARCH)?.focus();
    },
  };
};

export type TodoFilterControls = ReturnType<typeof useTodoFilters>;
