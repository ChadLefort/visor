import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { recordResult } from './history';
import { iosMetrics } from './ios';
import { ResultSchema } from './metrics';

// oxlint-disable-next-line visor/comments
// xcresulttool's output from three simulator runs, merged into one of each test, with the scroll
// tests' CPU readings added in the same shape as the streaming one's, and memory's `physical` as the
// change over the window that a run in one process reports.
const tests = await Bun.file(new URL('ios-metrics.fixture.json', import.meta.url)).json();

const destination = { platform: 'iphonesimulator', name: 'iPhone 17 simulator', os: 'iOS 27.2' };

const output = (measured: unknown = tests, appBytes = 61_234_567) => ({
  destination,
  appBytes,
  tests: measured,
});

type Test = { testIdentifier: string; testRuns: { metrics: { identifier: string }[] }[] };

const without = (identifier: string) =>
  (tests as Test[]).map((test) => ({
    ...test,
    testRuns: test.testRuns.map((run) => ({
      ...run,
      metrics: run.metrics.filter((metric) => metric.identifier !== identifier),
    })),
  }));

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

it("keeps each test's median in the bench's units, with the app's size", () => {
  const { destination: ran, metrics } = iosMetrics(output());

  expect(ran).toEqual(destination);
  expect(
    metrics.map(({ name, kind, unit, value }) => [name, kind, unit, Math.round(value)]),
  ).toEqual([
    ['ios: cold launch', 'ios timing', 'ms', 4112],
    ['ios: launch to content', 'ios timing', 'ms', 5976],
    ['ios: open long chat', 'ios timing', 'ms', 2253],
    ['ios: scroll cpu', 'ios cpu', 'ms', 1903],
    ['ios: scroll instructions', 'ios instructions', 'count', 15_111_222_500],
    ['ios: scroll while replying cpu', 'ios cpu', 'ms', 4512],
    ['ios: scroll while replying instructions', 'ios instructions', 'count', 36_123_456_700],
    ['ios: streaming cpu', 'ios cpu', 'ms', 13_308],
    ['ios: streaming instructions', 'ios instructions', 'count', 108_630_639_097],
    ['ios: memory after browsing', 'ios memory', 'B', 91_687_432],
    ['ios: peak memory while browsing', 'ios memory', 'B', 103_926_280],
    ['ios: app size', 'ios size', 'B', 61_234_567],
  ]);
});

it('keeps hitches as optional, since only a phone reports them', () => {
  const hitches = {
    displayName: 'Hitch Time Ratio (ios)',
    unitOfMeasurement: 'ms per s',
    measurements: [2, 3, 4],
  };

  const measured = (tests as Test[]).map((test) =>
    test.testIdentifier === 'PerformanceTests/testScrollLongChat()'
      ? {
          ...test,
          testRuns: [{ ...test.testRuns[0], metrics: [...test.testRuns[0].metrics, hitches] }],
        }
      : test,
  );

  expect(iosMetrics(output(measured)).metrics).toContainEqual({
    name: 'ios: scroll hitch ratio',
    kind: 'ios hitch',
    unit: 'ms/s',
    value: 3,
    optional: true,
  });
});

it('refuses a missing measurement and an unexpected unit', () => {
  expect(() => iosMetrics(output(without('com.apple.dt.XCTMetric_Clock.time.monotonic')))).toThrow(
    "didn't measure ios: launch to content, ios: open long chat",
  );

  const inMinutes = (tests as Test[]).map((test) => ({
    ...test,
    testRuns: test.testRuns.map((run) => ({
      ...run,
      metrics: run.metrics.map((metric) => ({ ...metric, unitOfMeasurement: 'min' })),
    })),
  }));

  expect(() => iosMetrics(output(inMinutes))).toThrow('in min, which isn');
});

it('records an iPhone run under its own group, with memory in MB', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bench-ios-'));
  const path = join(directory, 'history.sqlite');

  directories.push(directory);

  const baseline = ResultSchema.parse(
    await Bun.file(new URL('../../../perf/baseline.json', import.meta.url)).json(),
  );

  await recordResult(path, {
    ...baseline,
    machine: { ...baseline.machine, platform: destination.platform },
    metrics: iosMetrics(output()).metrics,
  });

  const db = new Database(path, { readonly: true });

  try {
    expect(db.query('SELECT platform FROM runs').get()).toEqual({ platform: 'iphonesimulator' });
    expect(
      db
        .query(
          "SELECT grp, unit, round(value) AS value FROM metrics WHERE name LIKE 'ios: %memory%'",
        )
        .all(),
    ).toEqual([
      { grp: 'ios', unit: 'MB', value: 87 },
      { grp: 'ios', unit: 'MB', value: 99 },
    ]);
  } finally {
    db.close();
  }
});
