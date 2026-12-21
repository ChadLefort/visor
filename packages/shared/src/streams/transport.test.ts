import { expect, test } from 'bun:test';

import { dashboardEventsPath, DashboardEventsQuerySchema } from './transport';

test('dashboardEventsPath formats desktop, debugPort and paneHost windows', () => {
  expect(dashboardEventsPath()).toBe('/api/events');
  expect(dashboardEventsPath('own')).toBe('/api/events?desktop=1');
  expect(dashboardEventsPath({ debugPort: 19_433 })).toBe('/api/events?desktop=1&debugPort=19433');
  expect(dashboardEventsPath({ paneHost: 'https://mac.local' })).toBe(
    '/api/events?paneHost=https%3A%2F%2Fmac.local',
  );
});

test('DashboardEventsQuerySchema accepts valid debugPort with desktop=1 and rejects out-of-range ports', () => {
  expect(DashboardEventsQuerySchema.parse({ desktop: '1', debugPort: '19433' })).toEqual({
    debugPort: 19_433,
  });
  expect(DashboardEventsQuerySchema.parse({ desktop: '1', debugPort: '80' })).toBe('own');
  expect(DashboardEventsQuerySchema.parse({ desktop: '1', debugPort: '70000' })).toBe('own');
  expect(DashboardEventsQuerySchema.parse({ debugPort: '19433' })).toBeUndefined();
});
