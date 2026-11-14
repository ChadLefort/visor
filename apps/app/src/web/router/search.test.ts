import { expect, it } from 'bun:test';

import { DashboardSearchSchema, viewFromPath } from './search';

const dashboardSearch = (search: Record<string, unknown>) => DashboardSearchSchema.parse(search);

it('keeps the shareable layout', () => {
  expect(dashboardSearch({ zen: true })).toEqual({ zen: true });
  expect(dashboardSearch({ terminal: 'full' })).toEqual({ terminal: 'full' });
  // Phones default to focus, so turning it off has to survive the search too.
  expect(dashboardSearch({ zen: false })).toEqual({ zen: false });
});

it('drops a focus value that is not a boolean', () => {
  expect(dashboardSearch({ zen: 'true' })).toEqual({});
});

it.each([
  'PROJ-123',
  'https://github.com/example/repository/pull/42',
  'todo-12345678-1234-4234-8234-123456789abc',
  'event-12345678-1234-4234-8234-123456789abc',
])('keeps a valid new-chat source link: %s', (link) => {
  expect(dashboardSearch({ link })).toEqual({ link });
});

it.each([
  'todo-invalid',
  'task-12345678-1234-4234-8234-123456789abc',
  'event-invalid',
  'chat-12345678-1234-4234-8234-123456789abc',
  'todo-12345678-1234-1234-8234-123456789abc',
  'event-12345678-1234-4234-1234-123456789abc',
  'proj-123',
  'javascript:alert(1)',
])('drops invalid new-chat links: %s', (link) => {
  expect(dashboardSearch({ link })).toEqual({});
});

it('reads the view from the first path segment', () => {
  expect(viewFromPath('/github/example/site/pull/4')).toBe('github');
  expect(viewFromPath('/development/PROJ-1')).toBe('conversation');
  expect(viewFromPath('/chat')).toBe('chat');
  expect(viewFromPath('/calendar')).toBe('calendar');
  expect(viewFromPath('/settings')).toBe('conversation');
});
