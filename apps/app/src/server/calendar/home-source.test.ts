import { expect, test } from 'bun:test';

import { readHome } from './home-source';

const range = { start: '2026-03-08', end: '2026-03-09', timeZone: 'UTC' };

// One event with an all-day date Visor can't read drops on its own; the calendar still reads.
test("drops a Home Assistant event with a malformed all-day date, and keeps the calendar's others", async () => {
  const read = await readHome(
    {
      configured: async () => true,
      calendars: async () => [{ entity_id: 'calendar.family', name: 'Family' }],
      events: async () => [
        { summary: 'Garbled', start: { date: 'March 8' } },
        { summary: 'Bins out', start: { date: '2026-03-08' }, end: { date: '2026-03-09' } },
      ],
    },
    range,
  );

  expect(read.homeError).toBeUndefined();
  expect(read.home.map((event) => [event.title, event.time])).toEqual([
    ['Bins out', { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-09' }],
  ]);
});
