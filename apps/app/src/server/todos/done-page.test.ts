import { expect, it } from 'bun:test';

import { donePage } from './actions';

it('pages to-dos completed in the same millisecond one at a time, each exactly once', () => {
  const completedAt = '2026-11-01T09:00:00.000Z';

  const done = [
    'todo-b0000000-0000-4000-8000-000000000000',
    'todo-a0000000-0000-4000-8000-000000000000',
    'todo-c0000000-0000-4000-8000-000000000000',
  ].map((id) => ({ id, completedAt }));

  done.push({
    id: 'todo-d0000000-0000-4000-8000-000000000000',
    completedAt: '2026-10-31T09:00:00.000Z',
  });

  const seen: string[] = [];
  let cursor: string | undefined;

  for (let round = 0; round <= done.length; round++) {
    const { page, next } = donePage(done, { cursor, limit: 1 });

    seen.push(...page.map((todo) => todo.id));

    if (!next) break;

    cursor = next;
  }

  expect(seen).toHaveLength(done.length);
  expect(seen.toSorted()).toEqual(done.map((todo) => todo.id).toSorted());
  expect(seen.at(-1)).toBe('todo-d0000000-0000-4000-8000-000000000000');
});
