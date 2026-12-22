import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { recordResult } from './history';
import { iosMetrics } from './ios-metrics';
import { ResultSchema } from './metrics';

// oxlint-disable-next-line visor/comments -- where the recorded xcresulttool output came from
// xcresulttool's output from three simulator runs, merged into one of each test, with the scroll
// tests' CPU readings added in the same shape as the streaming one's, memory's `physical` as the
// change over the window that a run in one process reports, and the heavy chat's tests added in the
// shape of the long chat's. The shaped chats' tests are the heavy chat's under their names.
const recorded: Test[] = await Bun.file(
  new URL('ios-metrics.fixture.json', import.meta.url),
).json();

const tests = recorded.flatMap((test) =>
  test.testIdentifier.includes('HeavyChat')
    ? [
        test,
        ...['Study', 'Ticket'].map((chat) => ({
          ...test,
          testIdentifier: test.testIdentifier.replace('Heavy', chat),
        })),
      ]
    : [test],
);

const destination = { platform: 'iphonesimulator', name: 'iPhone 17 simulator', os: 'iOS 27.2' };

const output = (measured: unknown = tests, appBytes = 61_234_567) => ({
  destination,
  appBytes,
  tests: measured,
});

type Test = { testIdentifier: string; testRuns: { metrics: { identifier: string }[] }[] };

const without = (identifier: string) =>
  tests.map((test) => ({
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
    ['ios: open heavy chat', 'ios timing', 'ms', 3380],
    ['ios: scroll heavy chat cpu', 'ios cpu', 'ms', 2855],
    ['ios: scroll heavy chat instructions', 'ios instructions', 'count', 22_666_833_750],
    ['ios: heavy chat live pass cpu', 'ios cpu', 'ms', 19_962],
    ['ios: heavy chat live pass instructions', 'ios instructions', 'count', 162_945_958_646],
    ['ios: memory after a heavy chat live pass', 'ios memory', 'B', 137_531_148],
    ['ios: peak memory in a heavy chat live pass', 'ios memory', 'B', 155_889_420],
    ['ios: scroll heavy chat on clear glass cpu', 'ios cpu', 'ms', 2855],
    [
      'ios: scroll heavy chat on clear glass instructions',
      'ios instructions',
      'count',
      22_666_833_750,
    ],
    ['ios: scroll heavy chat on solid glass cpu', 'ios cpu', 'ms', 2855],
    [
      'ios: scroll heavy chat on solid glass instructions',
      'ios instructions',
      'count',
      22_666_833_750,
    ],
    ['ios: open study chat', 'ios timing', 'ms', 3380],
    ['ios: scroll study chat cpu', 'ios cpu', 'ms', 2855],
    ['ios: scroll study chat instructions', 'ios instructions', 'count', 22_666_833_750],
    ['ios: study chat live pass cpu', 'ios cpu', 'ms', 19_962],
    ['ios: study chat live pass instructions', 'ios instructions', 'count', 162_945_958_646],
    ['ios: memory after a study chat live pass', 'ios memory', 'B', 137_531_148],
    ['ios: peak memory in a study chat live pass', 'ios memory', 'B', 155_889_420],
    ['ios: open ticket chat', 'ios timing', 'ms', 3380],
    ['ios: scroll ticket chat cpu', 'ios cpu', 'ms', 2855],
    ['ios: scroll ticket chat instructions', 'ios instructions', 'count', 22_666_833_750],
    ['ios: ticket chat live pass cpu', 'ios cpu', 'ms', 19_962],
    ['ios: ticket chat live pass instructions', 'ios instructions', 'count', 162_945_958_646],
    ['ios: memory after a ticket chat live pass', 'ios memory', 'B', 137_531_148],
    ['ios: peak memory in a ticket chat live pass', 'ios memory', 'B', 155_889_420],
    ['ios: app size', 'ios size', 'B', 61_234_567],
  ]);
});

it("keeps a real chat's readings when the run had one, and refuses a run that lost them", () => {
  const real = tests.flatMap((test) =>
    test.testIdentifier.includes('HeavyChat')
      ? [test, { ...test, testIdentifier: test.testIdentifier.replace('Heavy', 'Real') }]
      : [test],
  );

  expect(
    iosMetrics(output(real), 'board')
      .metrics.filter(({ name }) => name.includes('real chat'))
      .map(({ name, optional }) => [name, optional]),
  ).toEqual([
    ['ios: open real chat board', true],
    ['ios: scroll real chat board cpu', true],
    ['ios: scroll real chat board instructions', true],
    ['ios: real chat board live pass cpu', true],
    ['ios: real chat board live pass instructions', true],
    ['ios: memory after a real chat board live pass', true],
    ['ios: peak memory in a real chat board live pass', true],
  ]);
  expect(() => iosMetrics(output(), 'board')).toThrow("didn't measure ios: open real chat board");
});

it('keeps hitches as optional, since only a phone reports them', () => {
  const hitches = {
    displayName: 'Hitch Time Ratio (ios)',
    unitOfMeasurement: 'ms per s',
    measurements: [2, 3, 4],
  };

  const measured = tests.map((test) =>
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

  const inMinutes = tests.map((test) => ({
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
      { grp: 'ios', unit: 'MB', value: 131 },
      { grp: 'ios', unit: 'MB', value: 149 },
      { grp: 'ios', unit: 'MB', value: 131 },
      { grp: 'ios', unit: 'MB', value: 149 },
      { grp: 'ios', unit: 'MB', value: 131 },
      { grp: 'ios', unit: 'MB', value: 149 },
    ]);
  } finally {
    db.close();
  }
});
