import { expect, test } from 'bun:test';

import { settledDashboard } from './service';
import { dashboard } from './today.fixture';

const upcoming = { events: [], home: [] };

test("Today looks again while a calendar's first read is still going", async () => {
  const answers = [
    dashboard({ upcoming: { ...upcoming, reading: true } }),
    dashboard({ upcoming }),
  ];

  const waits: number[] = [];

  const settled = await settledDashboard(
    async () => answers.shift() ?? dashboard(),
    async (ms) => {
      waits.push(ms);
    },
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(waits).toEqual([2000]);
});

test('a dashboard whose calendars answered is used at once', async () => {
  const waits: number[] = [];

  const settled = await settledDashboard(
    async () => dashboard({ upcoming }),
    async (ms) => {
      waits.push(ms);
    },
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(waits).toEqual([]);
});
