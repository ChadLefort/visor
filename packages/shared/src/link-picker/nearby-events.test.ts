import { expect, test } from 'bun:test';

import type { CalendarEvent } from '../calendar/calendar';
import { nearestEvents } from './nearby-events';

const event = (title: string, start: string, end: string): CalendarEvent => ({
  id: `event-${title}`,
  revision: 0,
  title,
  body: '',
  time: { kind: 'timed', start, end, timeZone: 'UTC' },
  createdAt: start,
  updatedAt: start,
});

test('lists the events closest to now first, past or coming', () => {
  const events = [
    event('next month', '2026-02-01T09:00:00.000Z', '2026-02-01T10:00:00.000Z'),
    event('yesterday', '2025-12-31T09:00:00.000Z', '2025-12-31T10:00:00.000Z'),
    event('in three days', '2026-01-04T09:00:00.000Z', '2026-01-04T10:00:00.000Z'),
  ];

  expect(
    nearestEvents(events, Date.parse('2026-01-01T09:00:00.000Z')).map(({ title }) => title),
  ).toEqual(['yesterday', 'in three days', 'next month']);
});
