import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as z from 'zod/mini';

import { HEAVY_CHAT_ROUNDS, HEAVY_CHAT_TITLE, heavyChatReply } from '~/demo/heavy-chat/history';
import { LONG_CHAT_TITLE, LONG_CHAT_TURNS, longChatReply } from '~/demo/long-chat';
import { REAL_CHAT_END, realChatTitle } from '~/demo/real-chat/export-format';
import { SHAPED_CHATS } from '~/demo/shaped-chat/scenarios';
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

const chatReadings = (
  chat: 'Heavy' | 'Study' | 'Ticket' | 'Real',
  label: string,
  optional?: true,
): Reading[] => {
  const pass = `testStreamInto${chat}Chat`;
  const hitch = { matches: HITCHES, kind: 'ios hitch', optional: true } as const;

  const kept: Omit<Reading, 'optional'>[] = [
    { test: `testOpen${chat}Chat`, matches: CLOCK, name: `open ${label}`, kind: 'ios timing' },
    {
      test: `testScroll${chat}Chat`,
      matches: CPU_TIME,
      name: `scroll ${label} cpu`,
      kind: 'ios cpu',
    },
    {
      test: `testScroll${chat}Chat`,
      matches: INSTRUCTIONS,
      name: `scroll ${label} instructions`,
      kind: 'ios instructions',
    },
    { test: pass, matches: CPU_TIME, name: `${label} live pass cpu`, kind: 'ios cpu' },
    {
      test: pass,
      matches: INSTRUCTIONS,
      name: `${label} live pass instructions`,
      kind: 'ios instructions',
    },
    { test: pass, matches: MEMORY, name: `memory after a ${label} live pass`, kind: 'ios memory' },
    {
      test: pass,
      matches: PEAK_MEMORY,
      name: `peak memory in a ${label} live pass`,
      kind: 'ios memory',
    },
  ];

  return [
    ...kept.map((reading) => ({ ...reading, ...(optional ? { optional } : {}) })),
    { ...hitch, test: `testOpen${chat}Chat`, name: `open ${label} hitch ratio` },
    { ...hitch, test: `testScroll${chat}Chat`, name: `scroll ${label} hitch ratio` },
    { ...hitch, test: pass, name: `${label} live pass hitch ratio` },
  ];
};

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

export const iosMetrics = (written: unknown, realChat?: string) => {
  const { destination, appBytes, tests } = MeasurementsSchema.parse(written);

  const metricsOf = (test: string) =>
    tests
      .filter(({ testIdentifier }) => testIdentifier === `PerformanceTests/${test}()`)
      .flatMap(({ testRuns }) => testRuns.flatMap(({ metrics }) => metrics));

  const missing: string[] = [];
  const metrics: Metric[] = [];

  const readings = [
    ...IOS_READINGS,
    ...chatReadings('Heavy', 'heavy chat'),
    ...chatReadings('Study', 'study chat'),
    ...chatReadings('Ticket', 'ticket chat'),
    ...(realChat ? chatReadings('Real', `real chat ${realChat}`, true) : []),
  ];

  for (const reading of readings) {
    const metric = metricsOf(reading.test).find(reading.matches);

    if (metric) metrics.push(valueOf(reading, metric));
    else if (reading.matches !== HITCHES) missing.push(`ios: ${reading.name}`);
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

export const measureIos = async (origin: string, device?: string, realChat?: string) => {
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
        '--heavy-chat',
        HEAVY_CHAT_TITLE,
        '--heavy-reply',
        heavyChatReply(HEAVY_CHAT_ROUNDS),
        '--study-chat',
        SHAPED_CHATS['long-study-chat'].title,
        '--study-reply',
        SHAPED_CHATS['long-study-chat'].end,
        '--ticket-chat',
        SHAPED_CHATS['long-ticket-chat'].title,
        '--ticket-reply',
        SHAPED_CHATS['long-ticket-chat'].end,
        ...(realChat
          ? ['--real-chat', realChatTitle(realChat), '--real-reply', REAL_CHAT_END]
          : []),
        '--out',
        out,
      ],
      device,
    );

    if (!(await Bun.file(out).exists())) {
      throw new Error(`The iPhone bench wrote no measurements:\n${output.slice(-2000)}`);
    }

    return iosMetrics(await Bun.file(out).json(), realChat);
  } finally {
    await lan?.stop();
    await rm(directory, { recursive: true, force: true });
  }
};
