import { afterEach, expect, test } from 'bun:test';

import { parseLocalSnooze } from './snooze-options';

const originalTimezone = process.env.TZ;

afterEach(() => {
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
});

test('custom times use local time and reject empty, malformed, past, normalized and missing DST dates', () => {
  process.env.TZ = 'America/New_York';

  const now = Date.parse('2026-01-01T12:00:00-05:00');

  for (const value of [
    '',
    'tomorrow',
    '2026-01-01T12:00',
    '2025-12-31T09:00',
    '2026-02-30T09:00',
    '2026-03-08T02:30',
    '2026-01-02T09:00Z',
  ]) {
    expect(parseLocalSnooze(value, now)).toBeUndefined();
  }

  expect(parseLocalSnooze('2026-01-02T09:00', now)?.toISOString()).toBe('2026-01-02T14:00:00.000Z');
});
