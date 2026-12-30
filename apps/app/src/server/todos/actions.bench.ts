import { dashboardTodos } from './actions';
import type { StoredTodo } from './documents';

// oxlint-disable-next-line visor/comments -- the dashboard read's slowest pure step, as the rest of the read waits on Pi Durable and the other calendars
const owner = { id: 'owner', name: 'Demo Owner', username: 'demo' };
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const todo = (index: number): StoredTodo => ({
  id: `todo-${uuid(index)}`,
  revision: 2,
  title: `Todo ${index}`,
  notes: 'Check the pricing card on a phone.',
  ...(index % 3 ? {} : { dueAt: '2026-11-08T15:00:00.000Z', timeZone: 'UTC' }),
  ...(index % 7 ? {} : { completedAt: '2026-11-06T15:00:00.000Z' }),
  createdAt: `2026-10-${String((index % 28) + 1).padStart(2, '0')}T12:00:00.000Z`,
  updatedAt: '2026-11-01T12:00:00.000Z',
  owner,
});

const now = Date.parse('2026-11-08T12:00:00.000Z');
const todos = Array.from({ length: 60 }, (_, index) => todo(index));

const doc = {
  todos: Object.fromEntries(todos.map((item) => [item.id, item])),
  order: todos.map((item) => item.id).toReversed(),
};

export const benchmarks: Record<string, () => unknown> = {
  'dashboard: ordered todos (60)': () => dashboardTodos(doc, owner, now),
};
