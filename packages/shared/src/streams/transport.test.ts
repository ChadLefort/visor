import { expect, test } from 'bun:test';

import { dashboardEventsPath, DashboardEventsQuerySchema } from './transport';

test('dashboardEventsPath formats desktop and paneHost windows', () => {
  expect(dashboardEventsPath()).toBe('/api/events');
  expect(dashboardEventsPath('own')).toBe('/api/events?desktop=1');
  expect(dashboardEventsPath({ paneHost: 'https://mac.local' })).toBe(
    '/api/events?paneHost=https%3A%2F%2Fmac.local',
  );
});

test('DashboardEventsQuerySchema accepts own desktop and paneHost windows', () => {
  expect(DashboardEventsQuerySchema.parse({ desktop: '1' })).toBe('own');
  expect(DashboardEventsQuerySchema.parse({ paneHost: 'https://mac.local' })).toEqual({
    paneHost: 'https://mac.local',
  });
  expect(DashboardEventsQuerySchema.parse({})).toBeUndefined();
});
