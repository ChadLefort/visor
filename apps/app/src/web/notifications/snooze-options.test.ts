import { afterEach, expect, test } from 'bun:test';

import { localDateTime, parseLocalSnooze, snoozeTime } from './snooze-options';

const originalTimezone = process.env.TZ;

afterEach(() => {
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
});

test('hour presets are elapsed time, including across midnight and daylight saving', () => {
  process.env.TZ = 'America/New_York';

  const now = new Date('2026-03-08T01:30:00-05:00');

  expect(localDateTime(snoozeTime('hour', now))).toBe('2026-03-08T03:30');
  expect(snoozeTime('four-hours', now).getTime() - now.getTime()).toBe(4 * 3600_000);
  expect(localDateTime(snoozeTime('hour', new Date('2026-01-01T23:30:00-05:00')))).toBe(
    '2026-01-02T00:30',
  );
});

test('next workday always means a later weekday at 9am local, skipping the weekend', () => {
  process.env.TZ = 'America/New_York';

  for (const day of ['2026-03-06', '2026-03-07', '2026-03-08']) {
    const now = new Date(`${day}T08:00:00`);
    const next = snoozeTime('workday', now);

    expect(localDateTime(next)).toBe('2026-03-09T09:00');
    expect(next.toISOString()).toBe('2026-03-09T13:00:00.000Z');
    expect(now.getHours()).toBe(8);
  }

  expect(localDateTime(snoozeTime('workday', new Date('2026-03-09T08:00:00')))).toBe(
    '2026-03-10T09:00',
  );
});

test('next week is the following Monday at 9am, never today even on Monday morning', () => {
  process.env.TZ = 'Asia/Kolkata';

  for (const day of ['2026-01-05', '2026-01-06', '2026-01-10', '2026-01-11']) {
    expect(localDateTime(snoozeTime('week', new Date(`${day}T08:00:00`)))).toBe('2026-01-12T09:00');
  }

  expect(snoozeTime('week', new Date('2026-01-05T08:00:00')).toISOString()).toBe(
    '2026-01-12T03:30:00.000Z',
  );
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
