import { expect, test } from 'bun:test';

import {
  environmentChangedSinceStart,
  launchSummary,
  LaunchTimingSchema,
  logLaunchTiming,
} from './launch-timing';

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

// From the last launch's copy the backend starts at once, and the login shell ends behind it.
test('a launch from the copy says so, with the login shell read behind the backend', () => {
  expect(
    launchSummary({
      steps: [
        ['app code', 160],
        ['environment from the last launch', 210],
        ['backend spawned', 230],
        ['backend seen', 1400],
        ['page loaded', 1900],
        ['login shell', 2250],
      ],
      loginShell: 2050,
      environment: { from: 'last launch' },
    }),
  ).toEqual({
    total: 1900,
    phases:
      'app code at 160 ms, environment from the last launch at 210 ms, backend spawned at 230 ms, backend seen at 1400 ms, page loaded at 1900 ms, login shell at 2250 ms behind the backend (took 2050 ms)',
  });
});

test('what the login shell changed crosses as names only', () => {
  const report = (environment: unknown) =>
    LaunchTimingSchema.safeParse({ steps: [], environment }).success;

  expect(
    report({
      from: 'last launch',
      changes: { added: ['JIRA_API_TOKEN'], removed: [], changed: [] },
    }),
  ).toBe(true);
  expect(
    report({
      from: 'login shell',
      copy: { problem: 'unreadable', code: 'ERR_SECRETS_AUTH_FAILED' },
    }),
  ).toBe(true);
  expect(
    report({ from: 'last launch', changes: { added: ['TOKEN=secret'], removed: [], changed: [] } }),
  ).toBe(false);
  expect(report({ from: 'last launch', values: { TOKEN: 'secret' } })).toBe(false);
  expect(report({ from: 'login shell', copy: { problem: 'unreadable', code: 'no secret' } })).toBe(
    false,
  );
});

// Settings shows it beside the restart, for as long as this backend runs.
test('the backend remembers what changed since it started, from the launch that noticed', () => {
  logLaunchTiming({ steps: [['page loaded', 900]], environment: { from: 'last launch' } });
  expect(environmentChangedSinceStart()).toBeUndefined();

  const changes = { added: ['NEW_TOKEN'], removed: [], changed: ['PATH'] };

  logLaunchTiming({ steps: [['page loaded', 900]], environment: { from: 'last launch', changes } });
  expect(environmentChangedSinceStart()).toEqual(changes);
});
