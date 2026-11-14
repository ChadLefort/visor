import { expect, it } from 'bun:test';

import { pageOf } from './page';

it('pages rows archived in the same millisecond one at a time, each exactly once', () => {
  const at = '2026-11-01T09:00:00.000Z';

  // A Jira ticket's key beside chats', where a locale's order and plain code units disagree.
  const rows = ['chat-b', 'PROJ-1', 'chat-a', 'Proj-2', 'chat-c'].map((key) => ({ key, at }));

  rows.push({ key: 'chat-older', at: '2026-11-01T08:59:59.999Z' });

  const seen: string[] = [];
  let cursor: string | undefined;

  for (let round = 0; round <= rows.length; round++) {
    const { page, next } = pageOf(rows, { cursor, limit: 1 });

    seen.push(...page.map((row) => row.key));

    if (!next) break;

    cursor = next;
  }

  expect(seen.toSorted()).toEqual(rows.map((row) => row.key).toSorted());
  expect(seen).toHaveLength(rows.length);
  expect(seen.at(-1)).toBe('chat-older');
});
