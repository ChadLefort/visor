import type { CalendarEvent } from '@visor/shared/calendar/calendar';

export const event: CalendarEvent = {
  id: 'event-12345678-1234-4234-8234-123456789abc',
  revision: 3,
  title: 'Cake tasting',
  body: '',
  time: { kind: 'all-day', startDate: '2026-01-02', endDate: '2026-01-03' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export const eventPath = `/api/calendar/${event.id}`;

export const EVENTS = {
  '/api/calendar/sources': { events: [event], home: [] },
  [eventPath]: event,
  [`${eventPath}/edit`]: event,
};
