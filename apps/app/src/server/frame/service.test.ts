import { expect, test } from 'bun:test';

import { todayDashboard } from './service';
import { dashboard } from './today.fixture';

const upcoming = { events: [], home: [] };

test("Today looks again once a calendar's first read is done", async () => {
  const answers = [
    dashboard({ upcoming: { ...upcoming, reading: true } }),
    dashboard({ upcoming }),
  ];

  const ranges: unknown[] = [];

  const settled = await todayDashboard(
    {
      dashboard: async () => answers.shift() ?? dashboard(),
      calendar: {
        read: async (range) => {
          ranges.push(range);

          return { events: [], home: [] };
        },
        calendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }),
      },
    },
    Date.parse('2026-11-12T15:00:00Z'),
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(ranges).toHaveLength(1);
});

test('a dashboard whose calendars answered is used at once', async () => {
  let reads = 0;

  const settled = await todayDashboard(
    {
      dashboard: async () => dashboard({ upcoming }),
      calendar: {
        read: async () => {
          reads++;

          return { events: [], home: [] };
        },
        calendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }),
      },
    },
    Date.now(),
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(reads).toBe(0);
});
