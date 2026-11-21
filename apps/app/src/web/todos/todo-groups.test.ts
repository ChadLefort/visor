import { expect, it } from 'bun:test';

import { groupTodos, moveTarget } from './todo-groups';
import fixtures from './todo-groups.fixtures.json';

const NOW = new Date('2030-04-15T15:00:00.000Z');

it('puts overdue and due-today todos in Today, later ones by day, and undated ones in Someday', () => {
  const todos = [
    { id: 'later-2', dueAt: '2030-04-18T09:00:00.000Z' },
    { id: 'overdue', dueAt: '2030-04-14T09:00:00.000Z' },
    { id: 'someday' },
    { id: 'today', dueAt: '2030-04-15T22:00:00.000Z' },
    { id: 'later-1', dueAt: '2030-04-16T09:00:00.000Z' },
    { id: 'later-1b', dueAt: '2030-04-16T07:00:00.000Z' },
    { id: 'old', completedAt: '2030-04-10T09:00:00.000Z' },
    { id: 'new', completedAt: '2030-04-15T09:00:00.000Z' },
  ];

  const groups = groupTodos(todos, 'UTC', NOW);

  expect(groups.today.map((todo) => todo.id)).toEqual(['overdue', 'today']);
  expect(groups.upcoming.map(({ date, todos: day }) => [date, day.map((todo) => todo.id)])).toEqual(
    [
      ['2030-04-16', ['later-1', 'later-1b']],
      ['2030-04-18', ['later-2']],
    ],
  );
  expect(groups.someday.map((todo) => todo.id)).toEqual(['someday']);
  expect(groups.completed.map((todo) => todo.id)).toEqual(['new', 'old']);
});

it("uses the owner's day, so a late evening due date stays today", () => {
  const groups = groupTodos(
    [{ id: 'evening', dueAt: '2030-04-16T03:00:00.000Z' }],
    'America/Chicago',
    NOW,
  );

  expect(groups.today.map((todo) => todo.id)).toEqual(['evening']);
});

it('moves a dropped todo before the row it was dropped on, or before the next one in the list', () => {
  const order = ['a', 'b', 'c', 'd'];

  expect(moveTarget(order, 'd', 'b', 'before')).toBe('b');
  expect(moveTarget(order, 'a', 'b', 'after')).toBe('c');
  expect(moveTarget(order, 'd', 'b', 'after')).toBe('c');
  expect(moveTarget(order, 'a', 'd', 'after')).toBeNull();
});

it('sends no move for a todo dropped where it already is', () => {
  const order = ['a', 'b', 'c', 'd'];

  expect(moveTarget(order, 'b', 'b', 'before')).toBeUndefined();
  expect(moveTarget(order, 'b', 'b', 'after')).toBeUndefined();
  expect(moveTarget(order, 'b', 'c', 'before')).toBeUndefined();
  expect(moveTarget(order, 'b', 'a', 'after')).toBeUndefined();
  expect(moveTarget(order, 'd', 'c', 'after')).toBeUndefined();
});

// The iPhone app groups the same todos from this file, so its copy can't drift from groupTodos.
it('groups the todos the phone shares the same here', () => {
  const ids = (todos: readonly { id: string }[]) => todos.map((todo) => todo.id);

  for (const { todos, timeZone, now, groups } of fixtures) {
    const grouped = groupTodos(todos, timeZone, new Date(now));

    expect({
      today: ids(grouped.today),
      upcoming: grouped.upcoming.map(({ date, todos: day }) => ({ date, ids: ids(day) })),
      someday: ids(grouped.someday),
      completed: ids(grouped.completed),
    }).toEqual(groups);
  }
});
