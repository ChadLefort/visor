import { afterEach, expect, test } from 'bun:test';

import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';

import { LaunchTimingSchema, logLaunchTiming } from './launch-timing';
import type { LaunchTiming } from './launch-timing';
import { controlSocketReadyAt, markStartup } from './startup-timing';

const restore: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const undo of restore.splice(0)) await undo();
});

const launchLine = async (timing: LaunchTiming) => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'runtime'], sinks: ['capture'], lowestLevel: 'info' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  restore.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  logLaunchTiming(timing);

  const { total, phases } = records[0]?.properties ?? {};

  return { total, phases };
};

test("the launcher's steps read in the order they ended, from its start", async () => {
  expect(
    await launchLine({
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

test("the line says how long after the backend's control socket answered the launcher saw it", async () => {
  // oxlint-disable-next-line visor/comments -- startup marks are once per process
  // The backend marks its control socket once per process, and whichever mark came first stands.
  markStartup('control socket');

  const readyAt = controlSocketReadyAt() ?? 0;
  const launchedAt = Math.floor(readyAt) - 2040;

  expect(
    (await launchLine({ steps: [['backend seen', readyAt - launchedAt + 60]], launchedAt })).phases,
  ).toEndWith(", seen 60 ms after the backend's control socket answered");
});

test('a launch from the copy says so, with the login shell read behind the backend', async () => {
  expect(
    await launchLine({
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
  expect(report({ from: 'last launch', shell: 'timed out' })).toBe(true);
  expect(report({ from: 'last launch', shell: 'zsh: secret-token not found' })).toBe(false);
  expect(report({ from: 'login shell', copy: { problem: 'unreadable', code: 'no secret' } })).toBe(
    false,
  );
});
