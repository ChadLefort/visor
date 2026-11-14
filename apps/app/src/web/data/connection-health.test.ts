import { expect, test } from 'bun:test';

import { connectionHealth } from './connection-health';

test('a drop says nothing for its first moments, then reconnecting, then offline', () => {
  expect(connectionHealth({ visibleSince: 0 }, 10_000)).toBe('live');
  expect(connectionHealth({ downSince: 10_000, visibleSince: 0 }, 13_000)).toBe('live');
  expect(connectionHealth({ downSince: 10_000, visibleSince: 0 }, 15_000)).toBe('reconnecting');
  expect(connectionHealth({ downSince: 10_000, visibleSince: 0 }, 40_000)).toBe('offline');
});

test('coming back to the screen gives the streams a moment to reconnect first', () => {
  // Down since before the app was put away; back on screen two seconds ago.
  expect(connectionHealth({ downSince: 1_000, visibleSince: 60_000 }, 62_000)).toBe('live');
  expect(connectionHealth({ downSince: 1_000, visibleSince: 60_000 }, 65_000)).toBe('reconnecting');
  expect(connectionHealth({ downSince: 1_000, visibleSince: 60_000 }, 95_000)).toBe('offline');
});
