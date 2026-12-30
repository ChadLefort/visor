import { expect, it } from 'bun:test';

import { groupTodos, moveTarget } from './todo-groups';
import fixtures from './todo-groups.fixtures.json';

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
