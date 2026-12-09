import { expect, it } from 'bun:test';

import type { TodoFilters } from '@visor/shared/todos/todo-filters';
import type { Todo } from '@visor/shared/todos/todo-list';

import { admit, filterView, groupByProject, membership, membershipKey } from './todo-filters';
import type { Answers } from './todo-filters';
import type { TodoState } from './todo-state';

type Item = Pick<Todo, 'id' | 'title' | 'notes' | 'ticket' | 'project'>;

const VISOR = '/repos/visor';
const SITE = '/repos/site';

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
  ['orphan', {}],
  ['post', { project: SITE, work: { state: 'not-started' } }],
]);

const NONE: TodoFilters = { projects: [] };

const ids = (items: readonly Item[]) => items.map((item) => item.id);

const nameOf = (path: string) => path.split('/').at(-1) ?? path;

const READY: Answers = { progress: 'ready', projects: true };

const view = (filters: TodoFilters, completed: readonly Item[] = []) =>
  filterView({
    open: todos,
    completed,
    states,
    filters,
    members: membership('key', todos, states, filters),
    answers: READY,
    byProject: false,
    nameOf,
  });

it('counts as filtered only what narrows the list', () => {
  expect(view(NONE).filtered).toBe(false);
  expect(view({ ...NONE, q: '  ' }).filtered).toBe(false);
  expect(view({ ...NONE, state: 'finished' }).filtered).toBe(true);
});

it('narrows Completed by what a todo is, leaving the state filter out', () => {
  const narrowed = view({ projects: [VISOR], state: 'finished' }, todos);

  expect(ids(narrowed.completed)).toEqual(['split', 'login']);
  expect(narrowed.narrowsCompleted).toBe(true);
  expect(ids(view({ ...NONE, state: 'finished' }, todos).completed)).toEqual(ids(todos));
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
