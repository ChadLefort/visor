import { parseDate } from '@internationalized/date';
import type { CalendarEvent } from '@visor/shared/calendar';
import type { GoogleCalendarEvent, HomeCalendarEvent } from '@visor/shared/calendar-sources';

import { calendarItems } from './calendar-items';

const HOUR = 3_600_000;
const START = Date.parse('2026-11-01T00:00:00.000Z');
const at = (hours: number) => new Date(START + hours * HOUR).toISOString();
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

// A month view's six weeks of Visor's, Home Assistant's and Google's events, merged into day items.
const piEvent = (index: number): CalendarEvent => ({
  id: `event-${uuid(index)}`,
  title: `Meeting ${index}`,
  body: '',
  time: { kind: 'timed', start: at(index * 8 + 9), end: at(index * 8 + 10), timeZone: 'UTC' },
  revision: 0,
  createdAt: at(-240),
  updatedAt: at(-240),
});

const homeEvent = (index: number): HomeCalendarEvent => ({
  id: `calendar.family|event|${index}`,
  calendar: { id: 'calendar.family', name: 'Family' },
  title: `Family ${index}`,
  time:
    index % 5
      ? { kind: 'timed', start: at(index * 12 + 18), end: at(index * 12 + 20) }
      : {
          kind: 'all-day',
          startDate: at(index * 12).slice(0, 10),
          endDate: at(index * 12 + 48).slice(0, 10),
        },
});

const googleEvent = (index: number): GoogleCalendarEvent => ({
  id: `google-${index}`,
  calendar: { id: 'team@example.test', name: 'Team' },
  title: `Standup ${index}`,
  time: { kind: 'timed', start: at(index * 24 + 14), end: at(index * 24 + 14.25) },
  reminder: '5m',
});

const sources = {
  events: Array.from({ length: 120 }, (_, index) => piEvent(index)),
  home: Array.from({ length: 80 }, (_, index) => homeEvent(index)),
  google: Array.from({ length: 42 }, (_, index) => googleEvent(index)),
  reminder: '15m' as const,
};

const start = parseDate('2026-10-26');
const end = start.add({ days: 42 });

export const benchmarks: Record<string, () => unknown> = {
  'calendar: merge sources (month)': () => calendarItems(sources, undefined, start, end, 'UTC'),
};
