import type { Ticket } from '@visor/shared/chats/ticket';
import type { Cron } from '@visor/shared/crons/crons';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

const chat = (key: string, status: Ticket['status'], createdAt: string): Ticket => ({
  ...generalTicket,
  key,
  kind: 'chat',
  origin: 'cron',
  summary: 'Original cron title',
  status,
  createdAt,
  updatedAt: '2026-05-20T12:00:00Z',
});

export const cronFixture: Cron = {
  id: 'cron-fixture',
  name: 'Morning briefing',
  prompt: 'Summarize fixture notes',
  timeZone: 'UTC',
  schedule: { kind: 'interval', every: 24, unit: 'hours' },
  summary: 'Every 24 hours',
  enabled: true,
  revision: 0,
  createdAt: '2026-05-01T00:00:00Z',
  updatedAt: '2026-05-01T00:00:00Z',
  runs: [
    { at: '2026-05-04T09:00:00Z', status: 'started', chat: 'chat-project' },
    { at: '2026-05-03T09:00:00Z', status: 'started', chat: 'chat-answer' },
    { at: '2026-05-02T09:00:00Z', status: 'started', chat: 'chat-blocked' },
    { at: '2026-05-01T09:00:00Z', status: 'started', chat: 'chat-removed' },
    { at: '2026-05-01T08:00:00Z', status: 'failed', error: 'Fixture startup error' },
    { at: '2026-05-01T07:00:00Z', status: 'missed' },
    { at: '2026-05-01T06:00:00Z', status: 'skipped' },
  ],
};

export const cronSidebarDashboard: Dashboard = {
  ...dashboard,
  crons: [cronFixture],
  tickets: [{ ...generalTicket, key: 'unrelated-ticket', status: 'blocked' }],
  chats: [
    chat('chat-blocked', 'blocked', '2026-05-02T09:00:01Z'),
    { ...chat('chat-answer', 'waiting', '2026-05-03T09:00:01Z'), unseenCompletion: true },
    { ...chat('chat-project', 'running', '2026-05-04T09:00:01Z'), repository: '/fixture-project' },
    { ...chat('chat-active', 'running', '2026-05-05T09:00:01Z'), summary: 'Active cron' },
    { ...chat('chat-old', 'completed', '2026-04-01T09:00:01Z'), summary: 'Older cron' },
    { ...chat('chat-unrelated', 'blocked', '2026-05-05T10:00:00Z'), origin: 'discord' },
  ],
};
