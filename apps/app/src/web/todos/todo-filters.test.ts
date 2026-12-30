import { expect, it } from 'bun:test';

import type { TodoFilters } from '@visor/shared/todos/todo-filters';
import type { Todo } from '@visor/shared/todos/todo-list';

import { filterView, membership, membershipKey } from './todo-filters';
import type { Answers } from './todo-filters';
import type { TodoState } from './todo-state';

type Item = Pick<Todo, 'id' | 'title' | 'notes' | 'ticket' | 'project'>;

const VISOR = '/repos/visor';

const todos: Item[] = [
  { id: 'split', title: 'Split the bundle', notes: 'Settings is heavy', project: VISOR },
  { id: 'login', title: 'Fix the login loop', notes: '', ticket: 'TEST-5394' },
  { id: 'plants', title: 'Water the plants', notes: 'The fern too' },
  { id: 'backup', title: 'Find a backup schedule', notes: '' },
  { id: 'orphan', title: 'Look at a ticket', notes: '', ticket: 'ZZ-1' },
];

const states = new Map<string, TodoState>([
  ['split', { project: VISOR, work: { state: 'in-progress', key: 'chat-1' } }],
  ['login', { project: VISOR, work: { state: 'needs-you', key: 'TEST-5394' } }],
  ['plants', { work: { state: 'not-started' } }],
  ['backup', { work: { state: 'finished', key: 'chat-2' } }],
  ['orphan', {}],
]);

const NONE: TodoFilters = { projects: [] };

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

it("membership is worked out again for settings only where a ticket's project matters", () => {
  const waiting: Answers = { progress: 'ready', projects: false };
  const ready: Answers = { progress: 'ready', projects: true };

  expect(membershipKey(NONE, waiting, false)).toBe(membershipKey(NONE, ready, false));
  expect(membershipKey(NONE, waiting, true)).not.toBe(membershipKey(NONE, ready, true));
  expect(membershipKey({ ...NONE, projects: [VISOR] }, waiting, false)).not.toBe(
    membershipKey({ ...NONE, projects: [VISOR] }, ready, false),
  );
});
