import type { Todo, TodoProgress } from '@visor/shared/todo-list';

import { includesText } from '@/web/shared/filters/filters';

import type { TodoState } from './todo-state';
import type { TodosSearch } from './todos-search';

type Filterable = Pick<Todo, 'id' | 'title' | 'notes' | 'ticket' | 'project'>;

type States = ReadonlyMap<string, TodoState>;

export type WorkState = TodoProgress['state'];

/** What narrows the list: General and project picks are alternatives, General winning a tie. */
export type TodoFilters = Pick<TodosSearch, 'state' | 'show' | 'q'> & {
  projects: readonly string[];
};

/** A todo with no project and no ticket, which starts a general chat. */
export const isGeneral = (todo: Pick<Todo, 'project' | 'ticket'>) => !todo.project && !todo.ticket;

const matchesText = (todo: Filterable, q = '') =>
  includesText(q, todo.title, todo.notes, todo.ticket);

const matchesWhere = (todo: Filterable, states: States, { show, projects }: TodoFilters) => {
  if (show === 'general') return isGeneral(todo);

  const project = states.get(todo.id)?.project;

  return !projects.length || (project !== undefined && projects.includes(project));
};

const matchesState = (todo: Filterable, states: States, state?: WorkState) =>
  !state || states.get(todo.id)?.work?.state === state;

/** The todos the filters leave, in the order given. */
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

/** The todos the search and the project or General pick leave, whatever their state. */
export const filterByWhat = <T extends Filterable>(
  todos: readonly T[],
  states: States,
  filters: TodoFilters,
) => filterTodos(todos, states, { ...filters, state: undefined });

export const isFiltered = ({ state, show, q, projects }: TodoFilters) =>
  Boolean(state || show || q?.trim() || projects.length);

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

/** Each project the todos count under, by name, with how many count there. */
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

export type ProjectGroup<T> = { project?: string; name: string; todos: T[] };

/**
 * The todos a section per project, by name, those under none last. Within a section they keep
 * the order given, which is the owner's.
 */
export const groupByProject = <T extends Filterable>(
  todos: readonly T[],
  states: States,
  nameOf: (path: string) => string,
): ProjectGroup<T>[] => {
  const sections = new Map<string | undefined, T[]>();

  for (const todo of todos) {
    const project = states.get(todo.id)?.project;

    sections.set(project, [...(sections.get(project) ?? []), todo]);
  }

  const none = sections.get(undefined);

  const named = [...sections].flatMap(([project, items]) =>
    project === undefined ? [] : [{ project, name: nameOf(project), todos: items }],
  );

  return [
    ...named.toSorted((a, b) => a.name.localeCompare(b.name) || a.project.localeCompare(b.project)),
    ...(none ? [{ name: 'No project', todos: none }] : []),
  ];
};

/** Whether the answers the filters read have come, as `useStateAnswers` says. */
export type Answers = { progress: 'ready' | 'failed' | 'waiting'; projects: boolean };

/**
 * Which open todos the filters left when they or the answers they read last changed, and which
 * were on the page then.
 */
export type Membership = { key: string; kept: ReadonlySet<string>; seen: ReadonlySet<string> };

/**
 * What decides membership: the filters, and whether the answers they read have come. Settings
 * count only where a ticket's project matters, grouped by project or with projects picked.
 */
export const membershipKey = (
  { state, show, q, projects }: TodoFilters,
  answers: Answers,
  byProject: boolean,
) =>
  JSON.stringify([
    state,
    show,
    q?.trim(),
    projects,
    answers.progress,
    (byProject || projects.length > 0) && answers.projects,
  ]);

export const membership = <T extends Filterable>(
  key: string,
  open: readonly T[],
  states: States,
  filters: TodoFilters,
): Membership => ({
  key,
  kept: new Set(filterTodos(open, states, filters).map((todo) => todo.id)),
  seen: new Set(open.map((todo) => todo.id)),
});

/**
 * Membership with the todos new since it was worked out, as one just captured, each in if it
 * matches as it first shows; the same membership when there are none.
 */
export const admit = <T extends Filterable>(
  members: Membership,
  open: readonly T[],
  states: States,
  filters: TodoFilters,
): Membership => {
  // Under a state filter, one whose state isn't known yet waits to be seen until it is.
  const fresh = open.filter(
    (todo) => !members.seen.has(todo.id) && (!filters.state || states.get(todo.id)?.work),
  );

  if (!fresh.length) return members;

  return {
    key: members.key,
    kept: new Set([...members.kept, ...filterTodos(fresh, states, filters).map((todo) => todo.id)]),
    seen: new Set([...members.seen, ...fresh.map((todo) => todo.id)]),
  };
};

// A row stays, or stays out, until the filters change, so a Start or a new answer never moves
// rows under the pointer.
const steady = <T extends Filterable>(open: readonly T[], members: Membership) =>
  open.filter((todo) => members.kept.has(todo.id));

// A state filter waits for where the work stands, and projects wait for the settings that put a
// ticket under one, so nothing shows only to move once they come.
const isWaiting = (filters: TodoFilters, byProject: boolean, answers: Answers) =>
  (Boolean(filters.state) && answers.progress === 'waiting') ||
  ((byProject || filters.projects.length > 0) && !answers.projects);

type ViewInput<T> = {
  open: readonly T[];
  completed: readonly T[];
  states: States;
  filters: TodoFilters;
  members: Membership;
  answers: Answers;
  byProject: boolean;
  nameOf: (path: string) => string;
};

/**
 * What the filters leave of the open todos and the completed ones read, how many open ones they
 * hide, and the bar's counts, each over every open todo. The state filter leaves Completed alone,
 * since only open todos have a state.
 */
export const filterView = <T extends Filterable>({
  open,
  completed,
  states,
  filters,
  members,
  answers,
  byProject,
  nameOf,
}: ViewInput<T>) => {
  const shown = steady(open, members);
  const narrowsCompleted = isFiltered({ ...filters, state: undefined });

  return {
    shown,
    hidden: open.length - shown.length,
    filtered: isFiltered(filters),
    waiting: isWaiting(filters, byProject, answers),
    failed: answers.progress === 'failed',
    completed: narrowsCompleted ? filterByWhat(completed, states, filters) : [...completed],
    narrowsCompleted,
    counts: {
      open: open.length,
      states: stateCounts(open, states),
      projects: projectOptions(open, states, nameOf),
      general: open.filter(isGeneral).length,
    },
  };
};
