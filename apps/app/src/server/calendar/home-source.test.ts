import { expect, test } from 'bun:test';

import { homeSource } from './home-source';

test("drops a Home Assistant event with a malformed all-day date, and keeps the calendar's others", async () => {
  const { events } = homeSource({
    configured: async () => true,
    calendars: async () => [],
    events: async () => [
      { summary: 'Garbled', start: { date: 'March 8' } },
      { summary: 'Bins out', start: { date: '2026-03-08' }, end: { date: '2026-03-09' } },
    ],
  });

  const read = await events(
    { id: 'calendar.family', name: 'Family' },
    new Date('2026-03-08'),
    new Date('2026-03-09'),
  );

  expect(read.map((event) => [event.title, event.time])).toEqual([
    ['Bins out', { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-09' }],
  ]);
});
