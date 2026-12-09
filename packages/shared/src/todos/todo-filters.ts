import type { Todo, TodoProgress, TodoWork } from './todo-list';

type Filterable = Pick<Todo, 'id' | 'title' | 'notes' | 'ticket' | 'project'>;

export type FilterState = { project?: string; work?: Pick<TodoWork, 'state'> };

type States = ReadonlyMap<string, FilterState>;

export type WorkState = TodoProgress['state'];

/** What narrows the list: General and project picks are alternatives, General winning a tie. */
export type TodoFilters = {
  state?: WorkState;
  show?: 'general';
  q?: string;
  projects: readonly string[];
};

export const isGeneral = (todo: Pick<Todo, 'project' | 'ticket'>) => !todo.project && !todo.ticket;

const matchesText = (todo: Filterable, q = '') => {
  const query = q.trim().toLowerCase();

  return [todo.title, todo.notes, todo.ticket].some((value) =>
    value?.toLowerCase().includes(query),
  );
};

const matchesWhere = (todo: Filterable, states: States, { show, projects }: TodoFilters) => {
  if (show === 'general') return isGeneral(todo);

  const project = states.get(todo.id)?.project;

  return !projects.length || (project !== undefined && projects.includes(project));
};

const matchesState = (todo: Filterable, states: States, state?: WorkState) =>
  !state || states.get(todo.id)?.work?.state === state;

export const filterTodos = <T extends Filterable>(
  todos: readonly T[],
  states: States,
  filters: TodoFilters,
) =>
  todos.filter(
    (todo) =>
      matchesText(todo, filters.q) &&
      matchesWhere(todo, states, filters) &&
      matchesState(todo, states, filters.state),
  );

/**
 * How many open todos are in each state; one whose answer hasn't come, or whose instance doesn't
 * answer, counts in none.
 */
export const stateCounts = (todos: readonly Filterable[], states: States) => {
  const counts: Record<WorkState, number> = {
    'not-started': 0,
    'in-progress': 0,
    'needs-you': 0,
    finished: 0,
  };

  for (const todo of todos) {
    const state = states.get(todo.id)?.work?.state;

    if (state && state !== 'unknown') counts[state] += 1;
  }

  return counts;
};

export const projectOptions = (
  todos: readonly Filterable[],
  states: States,
  nameOf: (path: string) => string,
) => {
  const counts = new Map<string, number>();

  for (const todo of todos) {
    const project = states.get(todo.id)?.project;

    if (project) counts.set(project, (counts.get(project) ?? 0) + 1);
  }

  return [...counts]
    .map(([id, count]) => ({ id, label: nameOf(id), count }))
    .toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
};
