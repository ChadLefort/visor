import { expect, it } from 'bun:test';

import type { Todo } from '@visor/shared/todo-list';

import {
  admit,
  type Answers,
  filterByWhat,
  filterTodos,
  groupByProject,
  isFiltered,
  isGeneral,
  membership,
  membershipKey,
  projectOptions,
  stateCounts,
  type TodoFilters,
} from './todo-filters';
import type { TodoState } from './todo-state';

type Item = Pick<Todo, 'id' | 'title' | 'notes' | 'ticket' | 'project'>;

const VISOR = '/repos/visor';
const SITE = '/repos/site';

// A todo on its own project, a ticket-linked one under its ticket's project, general ones, and a
// ticket whose Jira project starts nowhere.
const todos: Item[] = [
  { id: 'split', title: 'Split the bundle', notes: 'Settings is heavy', project: VISOR },
  { id: 'login', title: 'Fix the login loop', notes: '', ticket: 'TEST-5394' },
  { id: 'plants', title: 'Water the plants', notes: 'The fern too' },
  { id: 'backup', title: 'Find a backup schedule', notes: '' },
  { id: 'orphan', title: 'Look at a ticket', notes: '', ticket: 'ZZ-1' },
  { id: 'post', title: 'Write the launch post', notes: '', project: SITE },
];

const states = new Map<string, TodoState>([
  ['split', { project: VISOR, work: { state: 'in-progress', key: 'chat-1' } }],
  ['login', { project: VISOR, work: { state: 'needs-you', key: 'TEST-5394' } }],
  ['plants', { work: { state: 'not-started' } }],
  ['backup', { work: { state: 'finished', key: 'chat-2' } }],
  // Its progress hasn't been answered yet.
  ['orphan', {}],
  ['post', { project: SITE, work: { state: 'not-started' } }],
]);

const NONE: TodoFilters = { projects: [] };

const ids = (items: readonly Item[]) => items.map((item) => item.id);

const filtered = (filters: Partial<TodoFilters>) =>
  ids(filterTodos(todos, states, { ...NONE, ...filters }));

const nameOf = (path: string) => path.split('/').at(-1) ?? path;

it('leaves every todo in its order with no filters', () => {
  expect(filtered({})).toEqual(ids(todos));
  expect(isFiltered(NONE)).toBe(false);
  expect(isFiltered({ ...NONE, q: '  ' })).toBe(false);
});

it('narrows to one state, leaving out a todo whose progress has not been answered', () => {
  expect(filtered({ state: 'not-started' })).toEqual(['plants', 'post']);
  expect(filtered({ state: 'in-progress' })).toEqual(['split']);
  expect(filtered({ state: 'needs-you' })).toEqual(['login']);
  expect(filtered({ state: 'finished' })).toEqual(['backup']);
  expect(isFiltered({ ...NONE, state: 'finished' })).toBe(true);
});

it("narrows to picked projects, a ticket-linked todo counting under its ticket's project", () => {
  expect(filtered({ projects: [VISOR] })).toEqual(['split', 'login']);
  expect(filtered({ projects: [VISOR, SITE] })).toEqual(['split', 'login', 'post']);
});

it('General shows the todos with no project and no ticket, and wins over project picks', () => {
  expect(filtered({ show: 'general' })).toEqual(['plants', 'backup']);
  expect(filtered({ show: 'general', projects: [VISOR] })).toEqual(['plants', 'backup']);
  expect(isGeneral({ ticket: 'ZZ-1' })).toBe(false);
});

it('searches the title, the notes and a ticket key, whatever the case', () => {
  expect(filtered({ q: 'LOGIN' })).toEqual(['login']);
  expect(filtered({ q: 'fern' })).toEqual(['plants']);
  expect(filtered({ q: 'test-5394' })).toEqual(['login']);
  expect(filtered({ q: ' the ' })).toEqual(['split', 'login', 'plants', 'post']);
});

it('combines the filters, and the rest are what they hide', () => {
  const both = filterTodos(todos, states, { projects: [VISOR], state: 'needs-you', q: 'loop' });

  expect(ids(both)).toEqual(['login']);
  expect(todos.length - both.length).toBe(5);
  expect(filtered({ projects: [SITE], state: 'in-progress' })).toEqual([]);
  expect(ids(filterByWhat(todos, states, { projects: [VISOR], state: 'finished' }))).toEqual([
    'split',
    'login',
  ]);
});

it('counts each state over the todos given, an unanswered one in none', () => {
  expect(stateCounts(todos, states)).toEqual({
    'not-started': 2,
    'in-progress': 1,
    'needs-you': 1,
    finished: 1,
  });
});

it('lists only the projects todos count under, by name, with their counts', () => {
  expect(projectOptions(todos, states, nameOf)).toEqual([
    { id: SITE, label: 'site', count: 1 },
    { id: VISOR, label: 'visor', count: 2 },
  ]);
});

it('groups by project by name, keeping the order given, with those under none last', () => {
  expect(
    groupByProject(todos, states, nameOf).map(({ name, project, todos: items }) => [
      name,
      project,
      ids(items),
    ]),
  ).toEqual([
    ['site', SITE, ['post']],
    ['visor', VISOR, ['split', 'login']],
    ['No project', undefined, ['plants', 'backup', 'orphan']],
  ]);
  expect(groupByProject(todos.slice(0, 1), states, nameOf).map(({ name }) => name)).toEqual([
    'visor',
  ]);
});

it('membership keeps what matched when the filters were set, and admits a new todo once its state is known', () => {
  const filters: TodoFilters = { ...NONE, state: 'not-started' };
  const members = membership('key', todos, states, filters);

  expect([...members.kept]).toEqual(['plants', 'post']);
  // The same todos never change membership, whatever their states become.
  expect(admit(members, todos, new Map(), filters)).toBe(members);

  const fresh = { id: 'fresh', title: 'Book the dentist', notes: '' };
  const unknown = admit(members, [...todos, fresh], states, filters);

  // Its state isn't known, so it isn't seen yet, and joins once it is.
  expect(unknown).toBe(members);

  const known = new Map(states).set('fresh', { work: { state: 'not-started' } });
  const joined = admit(members, [...todos, fresh], known, filters);

  expect([...joined.kept]).toEqual(['plants', 'post', 'fresh']);
  expect(joined.seen.has('fresh')).toBe(true);
});

it("membership is worked out again for settings only where a ticket's project matters", () => {
  const waiting: Answers = { progress: 'ready', projects: false };
  const ready: Answers = { progress: 'ready', projects: true };

  expect(membershipKey(NONE, waiting, false)).toBe(membershipKey(NONE, ready, false));
  expect(membershipKey(NONE, waiting, true)).not.toBe(membershipKey(NONE, ready, true));
  expect(membershipKey({ ...NONE, projects: [VISOR] }, waiting, false)).not.toBe(
    membershipKey({ ...NONE, projects: [VISOR] }, ready, false),
  );
});
