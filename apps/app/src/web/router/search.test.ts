import { expect, it } from 'bun:test';

import { DashboardSearchSchema, viewFromPath } from './search';

const dashboardSearch = (search: Record<string, unknown>) => DashboardSearchSchema.parse(search);

it('keeps the shareable layout', () => {
  expect(dashboardSearch({ zen: true })).toEqual({ zen: true });
  expect(dashboardSearch({ terminal: 'full' })).toEqual({ terminal: 'full' });
  expect(dashboardSearch({ zen: false })).toEqual({ zen: false });
});

it('drops a focus value that is not a boolean', () => {
  expect(dashboardSearch({ zen: 'true' })).toEqual({});
});

it('keeps a new-chat link it can open and drops any other', () => {
  expect(dashboardSearch({ link: 'PROJ-123' })).toEqual({ link: 'PROJ-123' });
  expect(dashboardSearch({ link: 'todo-invalid' })).toEqual({});
});

it('reads the view from the first path segment', () => {
  expect(viewFromPath('/github/example/site/pull/4')).toBe('github');
  expect(viewFromPath('/work/PROJ-1')).toBe('work');
  expect(viewFromPath('/chat')).toBe('chat');
  expect(viewFromPath('/calendar')).toBe('calendar');
  expect(viewFromPath('/settings')).toBe('work');
});
