import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { LONG_CHAT_TITLE, LONG_CHAT_TURNS, longChatReply } from '~/demo/long-chat';
import { discoverLanAddress } from '~/server/sharing/lan-address';

import { root } from './build';
import { forwardOnLan } from './lan-forward';
import { measured, median } from './metrics';
import type { Kind, Metric } from './metrics';
import { runChild } from './process';

const XcodeMetricSchema = z.object({
  displayName: z.string(),
  identifier: z.optional(z.string()),
  unitOfMeasurement: z.string(),
  measurements: z.array(z.number()).check(z.minLength(1)),
});

type XcodeMetric = z.infer<typeof XcodeMetricSchema>;

const MeasurementsSchema = z.object({
  destination: z.object({ platform: z.string(), name: z.string(), os: z.string() }),
  appBytes: z.number(),
  /** `xcrun xcresulttool get test-results metrics`, as it prints them. */
  tests: z.array(
    z.object({
      testIdentifier: z.string(),
      testRuns: z.array(z.object({ metrics: z.array(XcodeMetricSchema) })),
    }),
  ),
});

const identified =
  (pattern: RegExp) =>
  ({ identifier }: XcodeMetric) =>
    identifier !== undefined && pattern.test(identifier);

const LAUNCH = identified(
  /^com\.apple\.dt\.XCTMetric_ApplicationLaunch-ApplicationFirstFramePresentationResponsive\.duration$/,
);

const CLOCK = identified(/^com\.apple\.dt\.XCTMetric_Clock\.time\.monotonic$/);
const CPU_TIME = identified(/^com\.apple\.dt\.XCTMetric_CPU-.+\.time$/);
const INSTRUCTIONS = identified(/^com\.apple\.dt\.XCTMetric_CPU-.+\.instructions_retired$/);
// Memory bound to a running app reports `physical` as the change over the window, and what it
// holds at the end as `physical_absolute`.
const MEMORY = identified(/^com\.apple\.dt\.XCTMetric_Memory-.+\.physical_absolute$/);
const PEAK_MEMORY = identified(/^com\.apple\.dt\.XCTMetric_Memory-.+\.physical_peak$/);

// Only a phone reports hitches; a simulator leaves them out.
const HITCHES = ({ displayName }: XcodeMetric) => /hitch time ratio/i.test(displayName);

type Reading = {
  test: string;
  matches: (metric: XcodeMetric) => boolean;
  name: string;
  kind: Kind;
  optional?: true;
};

/** Each metric the bench keeps from PerformanceTests, and the test that measures it. */
const IOS_READINGS: Reading[] = [
  { test: 'testColdLaunch', matches: LAUNCH, name: 'cold launch', kind: 'ios timing' },
  { test: 'testLaunchToContent', matches: CLOCK, name: 'launch to content', kind: 'ios timing' },
  { test: 'testOpenLongChat', matches: CLOCK, name: 'open long chat', kind: 'ios timing' },
  {
    test: 'testOpenLongChat',
    matches: HITCHES,
    name: 'open long chat hitch ratio',
    kind: 'ios hitch',
    optional: true,
  },
  { test: 'testScrollLongChat', matches: CPU_TIME, name: 'scroll cpu', kind: 'ios cpu' },
  {
    test: 'testScrollLongChat',
    matches: INSTRUCTIONS,
    name: 'scroll instructions',
    kind: 'ios instructions',
  },
  {
    test: 'testScrollLongChat',
    matches: HITCHES,
    name: 'scroll hitch ratio',
    kind: 'ios hitch',
    optional: true,
  },
  {
    test: 'testStreamReplyWhileScrolling',
    matches: CPU_TIME,
    name: 'scroll while replying cpu',
    kind: 'ios cpu',
  },
  {
    test: 'testStreamReplyWhileScrolling',
    matches: INSTRUCTIONS,
    name: 'scroll while replying instructions',
    kind: 'ios instructions',
  },
  {
    test: 'testStreamReplyWhileScrolling',
    matches: HITCHES,
    name: 'scroll while replying hitch ratio',
    kind: 'ios hitch',
    optional: true,
  },
  { test: 'testStreamReply', matches: CPU_TIME, name: 'streaming cpu', kind: 'ios cpu' },
  {
    test: 'testStreamReply',
    matches: INSTRUCTIONS,
    name: 'streaming instructions',
    kind: 'ios instructions',
  },
  {
    test: 'testStreamReply',
    matches: HITCHES,
    name: 'streaming hitch ratio',
    kind: 'ios hitch',
    optional: true,
  },
  {
    test: 'testMemoryAfterBrowsing',
    matches: MEMORY,
    name: 'memory after browsing',
    kind: 'ios memory',
  },
  {
    test: 'testMemoryAfterBrowsing',
    matches: PEAK_MEMORY,
    name: 'peak memory while browsing',
    kind: 'ios memory',
  },
];

/** XCTest's units, as the bench's: what each becomes and what to multiply by. */
const unitOf = (unit: string) => {
  if (unit === 's') return { unit: 'ms', scale: 1000 };

  if (unit === 'kB') return { unit: 'B', scale: 1000 };

  if (unit === 'kI') return { unit: 'count', scale: 1000 };

  if (/^ms\s*(per|\/)\s*s$/i.test(unit)) return { unit: 'ms/s', scale: 1 };

  return { unit, scale: 1 };
};

const valueOf = (reading: Reading, metric: XcodeMetric) => {
  const { unit, scale } = unitOf(metric.unitOfMeasurement);
  const kept = measured(reading.kind, `ios: ${reading.name}`, 0);

  if (unit !== kept.unit) {
    throw new Error(
      `XCTest measured ${kept.name} in ${metric.unitOfMeasurement}, which isn't ${kept.unit}.`,
    );
  }

  return {
    ...kept,
    value: median(metric.measurements) * scale,
    ...(reading.optional ? { optional: true } : {}),
  };
};

/**
 * The iPhone bench's measurements as metrics, each the median of its test's iterations, and where
 * it ran. Every reading must be there except hitches, which only a phone reports.
 */
export const iosMetrics = (written: unknown) => {
  const { destination, appBytes, tests } = MeasurementsSchema.parse(written);

  const metricsOf = (test: string) =>
    tests
      .filter(({ testIdentifier }) => testIdentifier === `PerformanceTests/${test}()`)
      .flatMap(({ testRuns }) => testRuns.flatMap(({ metrics }) => metrics));

  const missing: string[] = [];
  const metrics: Metric[] = [];

  for (const reading of IOS_READINGS) {
    const metric = metricsOf(reading.test).find(reading.matches);

    if (metric) metrics.push(valueOf(reading, metric));
    else if (!reading.optional) missing.push(`ios: ${reading.name}`);
  }

  if (missing.length) throw new Error(`The iPhone bench didn't measure ${missing.join(', ')}.`);

  metrics.push(measured('ios size', 'ios: app size', appBytes));

  return { destination, metrics };
};

const runIosBench = (args: string[], device: string | undefined) =>
  runChild(
    'The iPhone bench',
    [
      process.execPath,
      'run',
      '--cwd',
      '../..',
      'ios:bench',
      ...args,
      ...(device ? ['--device', device] : []),
    ],
    { cwd: root, env: process.env },
  );

/** The UI tests and a Release app, on a simulator or the phone `device` names. */
export const buildIos = async (device?: string) => {
  await runIosBench(['build'], device);
};

/**
 * PerformanceTests against the demo at `origin`, which must have its long chat. A phone can't reach
 * this Mac's loopback, so a device run reaches the demo through a gate on the LAN.
 */
export const measureIos = async (origin: string, device?: string) => {
  const lan = device ? forwardOnLan(origin, await discoverLanAddress()) : undefined;
  const directory = await mkdtemp(join(tmpdir(), 'visor-ios-bench-'));
  const out = join(directory, 'measurements.json');

  try {
    const output = await runIosBench(
      [
        'test',
        '--server',
        lan?.origin ?? origin,
        ...(lan ? ['--header', lan.header] : []),
        '--chat',
        LONG_CHAT_TITLE,
        '--reply',
        longChatReply(LONG_CHAT_TURNS),
        '--out',
        out,
      ],
      device,
    );

    if (!(await Bun.file(out).exists())) {
      throw new Error(`The iPhone bench wrote no measurements:\n${output.slice(-2000)}`);
    }

    return iosMetrics(await Bun.file(out).json());
  } finally {
    await lan?.stop();
    await rm(directory, { recursive: true, force: true });
  }
};
