import type { Dashboard } from '@visor/shared/dashboard';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import type { Ticket } from '@visor/shared/types';

export const task: LocalTask = {
  id: 'task-12345678-1234-4234-8234-123456789abc',
  title: 'Summarize supplied notes',
  body: 'Notes for review',
  planning: 'backlog',
  revision: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const generalTicket: Ticket = {
  key: task.id,
  source: 'local',
  kind: 'general',
  summary: task.title,
  description: task.body,
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  results: [],
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
};

export const dashboard: Dashboard = {
  tickets: [],
  localTasks: [task],
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  archivedTickets: 0,
  doneTodos: 0,
  capabilities: { worktrees: false, chrome: false },
};
