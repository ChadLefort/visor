import type { CalendarEvent } from '@visor/shared/calendar';
import type { GoogleCalendarEvent, HomeCalendarEvent } from '@visor/shared/calendar-sources';
import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';

import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';
import { dashboard, generalTicket } from '~/web/local-tasks/test-fixtures';
import { todo } from '~/web/todos/todo.fixture';

export const fixtureConversation: Ticket = {
  ...generalTicket,
  key: 'chat-22222222-2222-4222-8222-222222222222',
  kind: 'chat',
  summary: 'Wake up conversation',
  snoozedUntil: '2030-04-15T15:00:00.000Z',
};

export const fixtureProjectConversation: Ticket = {
  ...fixtureConversation,
  key: 'chat-33333333-3333-4333-8333-333333333333',
  summary: 'Project notes',
  repository: '/fixture/project',
  snoozedUntil: undefined,
};

export const fixtureDashboard: Dashboard = {
  ...dashboard,
  todos: [{ ...todo, dueAt: '2030-04-15T12:00:00.000Z' }],
  chats: [fixtureConversation, fixtureProjectConversation],
  projects: [{ name: 'Fixture project', path: '/fixture/project' }],
};

const hourlyCron: Cron = {
  ...cronFixture,
  id: 'cron-hourly',
  name: 'File forwarded emails in Paperless',
  schedule: { kind: 'interval', every: 1, unit: 'hours' },
  nextRunAt: '2030-04-15T00:46:00.000Z',
  runs: [],
};

const dailyCron: Cron = {
  ...cronFixture,
  id: 'cron-daily',
  schedule: { kind: 'interval', every: 24, unit: 'hours' },
  nextRunAt: '2030-04-15T07:00:00.000Z',
  runs: [],
};

/** An hourly cron that crowds every day, and a daily one that doesn't. */
export const fixtureCronDashboard: Dashboard = {
  ...fixtureDashboard,
  crons: [hourlyCron, dailyCron],
};

export const fixtureEvent: CalendarEvent = {
  id: 'event-11111111-1111-4111-8111-111111111111',
  title: 'Design review',
  body: 'Review the local prototype.',
  location: 'Studio',
  time: {
    kind: 'timed',
    start: '2030-04-15T09:00:00.000Z',
    end: '2030-04-15T10:00:00.000Z',
    timeZone: 'UTC',
  },
  links: { conversationKeys: [fixtureConversation.key], urls: ['https://example.com/review'] },
  revision: 0,
  createdAt: '2030-04-01T00:00:00.000Z',
  updatedAt: '2030-04-01T00:00:00.000Z',
};

const family = { id: 'calendar.family', name: 'Family' };

export const fixtureHomeEvents: HomeCalendarEvent[] = [
  {
    id: 'calendar.family|dentist|2030-04-16T14:00:00.000Z',
    calendar: family,
    title: 'Dentist',
    location: 'Main Street',
    description: 'Bring the insurance card.',
    time: { kind: 'timed', start: '2030-04-16T14:00:00.000Z', end: '2030-04-16T15:00:00.000Z' },
  },
  {
    id: 'calendar.family|trip|2030-04-17',
    calendar: family,
    title: 'Lake trip',
    time: { kind: 'all-day', startDate: '2030-04-17', endDate: '2030-04-19' },
  },
];

export const fixtureGoogleEvents: GoogleCalendarEvent[] = [
  {
    id: 'google:owner@example.com|review',
    calendar: { id: 'owner@example.com', name: 'Chell' },
    title: 'Quarterly review',
    description:
      'Numbers first.<br><a href="https://meet.example.test/q2" onclick="steal()">Join the call</a><script>steal()</script>',
    link: 'https://calendar.google.com/calendar/event?eid=review',
    time: { kind: 'timed', start: '2030-04-18T10:00:00.000Z', end: '2030-04-18T11:00:00.000Z' },
  },
];
