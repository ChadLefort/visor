import { afterEach, expect, test } from 'bun:test';

import { type SnoozePreset, snoozeTime } from './snooze';
import cases from './snooze.fixtures.json';

const originalTimezone = process.env.TZ;

afterEach(() => {
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
});

test.each(cases)('$name', ({ timeZone, now, preset, until }) => {
  process.env.TZ = timeZone;

  const from = new Date(now);

  expect(snoozeTime(preset as SnoozePreset, from).toISOString()).toBe(until);
  expect(from.toISOString()).toBe(new Date(now).toISOString());
});
