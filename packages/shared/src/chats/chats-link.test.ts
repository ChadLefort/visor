import { expect, it } from 'bun:test';

import { parseChatLink } from './chats';

it.each(['todo', 'event'] as const)('keeps a %s source separate from Jira and PR links', (kind) => {
  const id = `${kind}-12345678-1234-4234-8234-123456789abc`;

  expect(parseChatLink(id)?.planningSource).toEqual({ kind, id });
  expect(parseChatLink(id)?.links).toBeUndefined();
});

it('preserves Jira and pull request links', () => {
  expect(parseChatLink('PROJ-42')?.links).toEqual({ linkedTicket: { key: 'PROJ-42' } });
  expect(parseChatLink('https://github.com/example/repository/pull/42')?.links).toEqual({
    pullRequest: 'https://github.com/example/repository/pull/42',
  });
  expect(parseChatLink('PROJ-42')?.planningSource).toBeUndefined();
  expect(
    parseChatLink('https://github.com/example/repository/pull/42')?.planningSource,
  ).toBeUndefined();
});

it.each([
  undefined,
  '',
  'todo-invalid',
  'task-12345678-1234-4234-8234-123456789abc',
  'event-invalid',
  'chat-12345678-1234-4234-8234-123456789abc',
  'todo-12345678-1234-1234-8234-123456789abc',
  'event-12345678-1234-4234-1234-123456789abc',
  'proj-42',
  'javascript:alert(1)',
])('does not turn unsupported links into Jira keys: %s', (link) => {
  expect(parseChatLink(link)?.links).toBeUndefined();
  expect(parseChatLink(link)?.planningSource).toBeUndefined();
});
