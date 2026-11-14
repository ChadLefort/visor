import { expect, test } from 'bun:test';

import { launchSummary, LaunchTimingSchema } from './launch-timing';

test("the launcher's steps read in the order they ended, from its start", () => {
  expect(
    launchSummary({
      steps: [
        ['app code', 180.4],
        ['window', 260],
        ['runtime check', 330],
        ['first frame', 310],
        ['login shell', 900],
        ['backend spawned', 905],
        ['backend seen', 2100],
        ['page loaded', 2300],
      ],
      loginShell: 640.2,
    }),
  ).toEqual({
    total: 2300,
    phases:
      'app code at 180 ms, window at 260 ms, first frame at 310 ms, runtime check at 330 ms, login shell at 900 ms (took 640 ms), backend spawned at 905 ms, backend seen at 2100 ms, page loaded at 2300 ms',
  });
});

// It crosses the control socket from the launcher, so only known steps and numbers get through.
test('launch times carry only known steps and plain numbers', () => {
  expect(LaunchTimingSchema.safeParse({ steps: [['window', 12]] }).success).toBe(true);
  expect(LaunchTimingSchema.safeParse({ steps: [['/Users/owner', 12]] }).success).toBe(false);
  expect(LaunchTimingSchema.safeParse({ steps: [['window', -1]] }).success).toBe(false);
  expect(LaunchTimingSchema.safeParse({ steps: [], path: '/Users/owner' }).success).toBe(false);
});

// Lined up with the backend's own clock, the launcher's poll and its busy spells show.
test("the line says how long after the backend's control socket answered the launcher saw it", () => {
  expect(
    launchSummary(
      { steps: [['backend seen', 2100]], launchedAt: 1_700_000_000_000 },
      1_700_000_002_040,
    ).phases,
  ).toBe("backend seen at 2100 ms, seen 60 ms after the backend's control socket answered");
});
