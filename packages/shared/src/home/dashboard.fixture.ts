import type { Ticket } from '../chats/ticket';
import { orderedSections } from '../sections/section-order';
import type { LocalTask } from '../tasks/local-tasks';
import { conversationsOf } from './dashboard';
import type { Dashboard } from './dashboard';

export const task: LocalTask = {
  id: 'task-12345678-1234-4234-8234-123456789abc',
  title: 'Summarize supplied notes',
  body: 'Notes for review',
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

export const emptyDashboard = (overrides: Partial<Dashboard> = {}): Dashboard => ({
  tickets: [],
  chats: [],
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
  ...overrides,
});

export const dashboard: Dashboard = {
  tickets: [],
  localTasks: [task],
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
};

export const withSections = (data: Dashboard): Dashboard => ({
  ...data,
  sections:
    data.sections ??
    orderedSections(
      conversationsOf(data),
      (data.projects ?? []).map(({ path }) => path),
      {},
    ),
});
