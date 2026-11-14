import { expect, it } from 'bun:test';

import { reorder } from './reorder';

it('reorders the list the way the server will', () => {
  const todos = ['a', 'b', 'c'].map((id) => ({ id }));

  expect(reorder(todos, 'c', 'a').map((todo) => todo.id)).toEqual(['c', 'a', 'b']);
  expect(reorder(todos, 'a', null).map((todo) => todo.id)).toEqual(['b', 'c', 'a']);
  expect(reorder(todos, 'missing', 'a').map((todo) => todo.id)).toEqual(['a', 'b', 'c']);
});
