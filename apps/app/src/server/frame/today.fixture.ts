import type { Dashboard } from '@visor/shared/dashboard';
import type { Todo } from '@visor/shared/todo-list';
import type { Ticket } from '@visor/shared/types';

/** Wednesday noon in UTC, which the frame's tests use as their time zone. */
export const NOW = Date.parse('2026-11-11T12:00:00Z');
export const CLOCK = { now: NOW, timeZone: 'UTC' };

export const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  key: 'TEST-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Fix the login',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [
    { id: 'implement', name: 'Implement' },
    { id: 'validate', name: 'Validate' },
    { id: 'publish', name: 'Publish' },
  ],
  results: [],
  createdAt: '2026-11-11T08:00:00.000Z',
  updatedAt: '2026-11-11T09:00:00.000Z',
  ...overrides,
});

export const todo = (overrides: Partial<Todo> = {}): Todo => ({
  id: 'todo-11111111-1111-4111-8111-111111111111',
  title: 'Take out the bins',
  notes: '',
  revision: 3,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
});

export const dashboard = (overrides: Partial<Dashboard> = {}): Dashboard => ({
  tickets: [],
  chats: [],
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  archivedTickets: 0,
  doneTodos: 0,
  capabilities: { worktrees: false, chrome: false },
  ...overrides,
});
