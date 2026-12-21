import * as z from 'zod/mini';

import { measured, median, percentile } from './metrics';
import type { Kind, Metric } from './metrics';

const LaunchSchema = z.object({
  firstFrameMs: z.number(),
  contentMs: z.number(),
  interactiveMs: z.number(),
  openedAtSize: z.boolean(),
});

const ReportSchema = z.object({
  launch: LaunchSchema,
  display: z.object({
    nominalHz: z.number(),
    refreshMs: z.number().check(z.positive()),
    width: z.number(),
    height: z.number(),
  }),
});

const LaunchesSchema = z.array(ReportSchema).check(z.minLength(1));

const IdleWindowsSchema = z
  .array(z.object({ cpuMs: z.number(), wakeups: z.number() }))
  .check(z.minLength(1));

const SampleSchema = z.object({
  frames: z.array(z.number()).check(z.minLength(2)),
  stalls: z.array(z.number()),
  walls: z.array(z.number()),
});

const VisitSchema = z.object({
  ...SampleSchema.shape,
  frames: z.array(z.number()),
  contentMs: z.number(),
  dataMs: z.number(),
  requests: z.number(),
});

const VisitsSchema = z.object({
  ...ReportSchema.shape,
  visits: z.record(
    z.string(),
    z.object({ first: VisitSchema, again: z.array(VisitSchema).check(z.minLength(1)) }),
  ),
});

/** Each screen the visits script opens, beside the web page `measureLoads` loads for it, if any. */
export const SCREENS = {
  home: '/',
  chats: '/chat',
  ticket: '/work/$key',
  'heavy chat': undefined,
  calendar: '/calendar',
  todos: '/todos',
  jira: '/jira',
  github: '/github',
  code: '/code',
} as const;

const SuiteSchema = z.object({
  ...ReportSchema.shape,
  steps: z.record(z.string(), z.array(SampleSchema).check(z.minLength(1))),
  failures: z.record(z.string(), z.string()),
});

const SUITES = ['frames', 'shaped', 'places', 'panes', 'code', 'busy'] as const;

// The list steps run against a demo of their own, started with --long-lists.
const ListsSchema = z.object({ suites: z.object({ lists: SuiteSchema }) });

type Suite = (typeof SUITES)[number] | 'lists';

/**
 * Each step `apps/ios/VisorMac/Bench/BenchSuites.swift` runs, the suite it runs in, and its budgets:
 * `hitch`, the most hitch time it may take per second, whatever the display's refresh, and `wall`, the
 * most milliseconds to the frame that shows what it did. A step that `settles` acts once and waits:
 * one stall more or less moves all its readings, and it lands quickly or slowly from run to run, so
 * its readings are informational and only its budgets gate. Budgets are 1.5 times mac-m1's slowest
 * iteration, rounded up to 50, at least 200 ms/s of hitch and 150 ms of time; a step that can hitch
 * nearly every frame has none.
 */
const STEPS: Record<string, { suite: Suite; settles?: true; hitch?: number; wall?: number }> = {
  'open conversation': { suite: 'frames', settles: true, wall: 1300 },
  'back to chat': { suite: 'frames', settles: true, wall: 1300 },
  'scroll long chat': { suite: 'frames', hitch: 550 },
  'scroll long chat slow': { suite: 'frames', hitch: 200 },
  'scroll heavy chat': { suite: 'frames', hitch: 350 },
  'scroll heavy chat slow': { suite: 'frames', hitch: 200 },
  'vim line keys': { suite: 'frames', hitch: 200 },
  'vim page keys': { suite: 'frames', hitch: 200 },
  'drawer toggle': { suite: 'frames', settles: true, hitch: 700, wall: 150 },
  'history drawer toggle': { suite: 'frames', settles: true, hitch: 750, wall: 150 },
  'open commit': { suite: 'frames', settles: true },
  'drawer drag': { suite: 'frames' },
  'chat sidebar toggle': { suite: 'frames', settles: true, hitch: 600, wall: 200 },
  'chat window resize': { suite: 'frames' },
  streaming: { suite: 'frames', hitch: 450 },
  typing: { suite: 'frames', hitch: 850, wall: 150 },
  'open handoff ticket chat': { suite: 'shaped', settles: true, hitch: 850, wall: 1150 },
  'scroll handoff ticket chat': { suite: 'shaped', hitch: 200 },
  'scroll handoff ticket chat slow': { suite: 'shaped', hitch: 200 },
  'streaming handoff ticket chat': { suite: 'shaped', hitch: 350 },
  'open design ticket chat': { suite: 'shaped', settles: true, wall: 1150 },
  'scroll design ticket chat': { suite: 'shaped', hitch: 500 },
  'scroll design ticket chat slow': { suite: 'shaped', hitch: 200 },
  'streaming design ticket chat': { suite: 'shaped', hitch: 400 },
  'rail work': { suite: 'places', settles: true, hitch: 250, wall: 350 },
  'rail chats': { suite: 'places', settles: true, hitch: 200, wall: 350 },
  'rail todos': { suite: 'places', settles: true, hitch: 200, wall: 350 },
  'rail calendar': { suite: 'places', settles: true, hitch: 200, wall: 400 },
  'rail code': { suite: 'places', settles: true, hitch: 200, wall: 450 },
  'rail jira': { suite: 'places', settles: true, hitch: 350, wall: 300 },
  'rail github': { suite: 'places', settles: true, hitch: 350, wall: 350 },
  'rail servers': { suite: 'places', settles: true, hitch: 400, wall: 400 },
  'rail usage': { suite: 'places', settles: true, hitch: 200, wall: 250 },
  'palette open': { suite: 'places', settles: true, hitch: 800, wall: 250 },
  'palette switch': { suite: 'places', settles: true, hitch: 550, wall: 350 },
  'palette typing': { suite: 'places', hitch: 900, wall: 150 },
  'sidebar toggle': { suite: 'places', settles: true, hitch: 350, wall: 200 },
  'sidebar toggle interrupted': { suite: 'places', settles: true },
  'home sidebar toggle': { suite: 'places', settles: true, hitch: 300, wall: 200 },
  'tab switch': { suite: 'places', settles: true, hitch: 400, wall: 200 },
  'jira window resize': { suite: 'places' },
  'scroll archived chats list': { suite: 'lists' },
  'scroll todos list': { suite: 'lists' },
  'scroll jira list': { suite: 'lists' },
  'scroll github list': { suite: 'lists' },
  'scroll jira ticket': { suite: 'lists' },
  'pane divider drag': { suite: 'panes', hitch: 200 },
  'maximize restore': { suite: 'panes', settles: true, hitch: 200 },
  'pane drag to dock': { suite: 'panes', hitch: 200 },
  'pane focus': { suite: 'panes', settles: true, hitch: 200, wall: 200 },
  'code open file': { suite: 'code', settles: true, hitch: 200, wall: 150 },
  'code tab switch': { suite: 'code', settles: true, hitch: 200, wall: 150 },
  'code find file': { suite: 'code' },
  'busy scroll heavy chat': { suite: 'busy' },
  'busy typing': { suite: 'busy', wall: 150 },
  'busy divider drag': { suite: 'busy', hitch: 950 },
  'busy maximize restore': { suite: 'busy', settles: true },
  'busy tab switch': { suite: 'busy', settles: true, hitch: 900, wall: 400 },
  'busy drag to dock': { suite: 'busy' },
};

const MeasurementsSchema = z.object({
  os: z.string(),
  appBytes: z.number(),
  launches: LaunchesSchema,
  fresh: LaunchesSchema,
  idle: z.object({
    ...ReportSchema.shape,
    idle: z.object({ visible: IdleWindowsSchema, occluded: IdleWindowsSchema }),
  }),
  browse: z
    .array(
      z.object({
        ...ReportSchema.shape,
        browse: z.object({ footprint: z.number(), peak: z.number() }),
      }),
    )
    .check(z.minLength(1)),
  busyLaunches: z
    .array(
      z.object({
        ...ReportSchema.shape,
        busy: z.object({ layoutMs: z.number(), cpuMs: z.number(), footprint: z.number() }),
      }),
    )
    .check(z.minLength(1)),
  visits: z.array(VisitsSchema).check(z.minLength(1)),
  suites: z.object(Object.fromEntries(SUITES.map((suite) => [suite, SuiteSchema]))),
});

type Measurements = z.infer<typeof MeasurementsSchema>;

type Sample = z.infer<typeof SampleSchema>;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const sampleStats = ({ frames, stalls, walls }: Sample, refreshMs: number) => {
  const late = frames.filter((duration) => Math.round(duration / refreshMs) > 1);

  return {
    p50: median(frames),
    p95: percentile(frames, 0.95),
    worst: Math.max(...frames),
    dropped: sum(late.map((duration) => Math.round(duration / refreshMs) - 1)),
    hitch: sum(late.map((duration) => duration - refreshMs)) / (sum(frames) / 1000),
    hangs: stalls.length,
    wall: walls.length ? median(walls) : Number.NaN,
  };
};

type Stat = keyof ReturnType<typeof sampleStats>;

// The longest frame, the dropped frames and the hangs each turn on a stray stall or two, which
// repeat runs of the same code don't share, and the 95th percentile moves a whole refresh when a few
// more frames run late, so they're shown but gate nothing.
const STEP_READINGS = [
  { name: 'frame p50', kind: 'mac frame', stat: 'p50', gates: true },
  { name: 'frame p95', kind: 'mac frame', stat: 'p95', gates: false },
  { name: 'worst frame', kind: 'mac worst', stat: 'worst', gates: false },
  { name: 'dropped frames', kind: 'mac dropped', stat: 'dropped', gates: false },
  { name: 'hitch ratio', kind: 'mac hitch', stat: 'hitch', gates: true },
  { name: 'hangs', kind: 'mac hangs', stat: 'hangs', gates: false },
] as const satisfies { name: string; kind: Kind; stat: Stat; gates: boolean }[];

const mac = (kind: Kind, name: string, values: number[], budget?: number) =>
  measured(kind, `mac: ${name}`, median(values), budget);

const shown = (metric: Metric): Metric => ({ ...metric, informational: true });

const stepReadings = (name: string, samples: Sample[], refreshMs: number): Metric[] => {
  const { hitch, wall, settles } = STEPS[name];
  const stats = samples.map((sample) => sampleStats(sample, refreshMs));
  const values = (stat: Stat) => stats.map((each) => each[stat]);
  const timed = samples.every(({ walls }) => walls.length);

  return [
    ...STEP_READINGS.map((reading) => {
      const metric = mac(
        reading.kind,
        `${name} ${reading.name}`,
        values(reading.stat),
        reading.stat === 'hitch' ? hitch : undefined,
      );

      return reading.gates && !settles ? metric : shown(metric);
    }),
    ...(timed
      ? [mac('mac step', `${name} time`, values('wall'), wall)].map(
          settles ? shown : (metric) => metric,
        )
      : []),
  ];
};

type Suites = Measurements['suites'] & z.infer<typeof ListsSchema>['suites'];

const suiteReadings = (suites: Suites) =>
  Object.entries(STEPS).flatMap(([name, { suite }]) => {
    const { steps, display } = suites[suite];
    const samples = steps[name];

    if (!samples) throw new Error(`Visor Bench's ${suite} suite measured no ${name}.`);

    return stepReadings(name, samples, display.refreshMs);
  });

const launchReadings = (prefix: string, launches: Measurements['launches']) => [
  mac(
    'mac timing',
    prefix ? `${prefix} launch` : 'cold launch',
    launches.map(({ launch }) => launch.firstFrameMs),
  ),
  mac(
    'mac timing',
    `${prefix ? `${prefix} ` : ''}launch to content`,
    launches.map(({ launch }) => launch.contentMs),
  ),
  mac(
    'mac timing',
    `${prefix ? `${prefix} ` : ''}launch to interactive`,
    launches.map(({ launch }) => launch.interactiveMs),
  ),
];

const idleReadings = ({ idle }: Measurements['idle']) => [
  mac(
    'mac cpu',
    'idle cpu',
    idle.visible.map(({ cpuMs }) => cpuMs),
  ),
  mac(
    'mac cpu',
    'idle cpu occluded',
    idle.occluded.map(({ cpuMs }) => cpuMs),
  ),
  mac(
    'mac wakeups',
    'idle wakeups',
    idle.visible.map(({ wakeups }) => wakeups),
  ),
  mac(
    'mac wakeups',
    'idle wakeups occluded',
    idle.occluded.map(({ wakeups }) => wakeups),
  ),
];

const readings = (measurements: Measurements, suites: Suites): Metric[] => [
  ...launchReadings('', measurements.launches),
  ...launchReadings('fresh', measurements.fresh),
  ...idleReadings(measurements.idle),
  mac(
    'mac memory',
    'memory after browsing',
    measurements.browse.map(({ browse }) => browse.footprint),
  ),
  mac(
    'mac memory',
    'peak memory while browsing',
    measurements.browse.map(({ browse }) => browse.peak),
  ),
  mac(
    'mac timing',
    'busy layout restore',
    measurements.busyLaunches.map(({ busy }) => busy.layoutMs),
  ),
  mac(
    'mac cpu',
    'busy idle cpu',
    measurements.busyLaunches.map(({ busy }) => busy.cpuMs),
  ),
  mac(
    'mac memory',
    'busy memory',
    measurements.busyLaunches.map(({ busy }) => busy.footprint),
  ),
  ...screenReadings(measurements.visits),
  ...suiteReadings(suites),
  measured('mac size', 'mac: app size', measurements.appBytes),
];

type Visit = z.infer<typeof VisitSchema>;

// A visit's times wait on the demo's answers and on what else the app is fetching then, so only its
// requests gate.
const visitReadings = (prefix: string, screen: string, visits: Visit[]) => [
  shown(
    mac(
      'mac visit',
      `${prefix} ${screen} first content`,
      visits.map(({ contentMs }) => contentMs),
    ),
  ),
  shown(
    mac(
      'mac visit',
      `${prefix} ${screen} data`,
      visits.map(({ dataMs }) => dataMs),
    ),
  ),
  mac(
    'mac requests',
    `${prefix} ${screen} api requests`,
    visits.map(({ requests }) => requests),
  ),
];

const screenReadings = (launches: Measurements['visits']) =>
  Object.keys(SCREENS).flatMap((screen) => {
    const seen = launches.map(({ visits }) => visits[screen]);

    if (seen.some((visit) => !visit)) throw new Error(`Visor Bench never visited ${screen}.`);

    return [
      ...visitReadings(
        'visit',
        screen,
        seen.map(({ first }) => first),
      ),
      ...visitReadings(
        'revisit',
        screen,
        seen.flatMap(({ again }) => again),
      ),
    ];
  });

const failures = (suites: Suites) =>
  Object.entries(suites).flatMap(([suite, { failures: failed }]) =>
    Object.entries(failed).map(([step, reason]) => `${suite}: ${step}: ${reason}`),
  );

/** Readings from what the Mac bench wrote, and what it wrote for the list steps against their own demo. */
export const macMetrics = (written: unknown, lists: unknown) => {
  const measurements = MeasurementsSchema.parse(written);
  const suites = { ...measurements.suites, ...ListsSchema.parse(lists).suites };
  const { display } = measurements.suites.frames;
  const failed = failures(suites);

  if (failed.length) {
    throw new Error(`Visor Bench's steps failed:\n${failed.join('\n')}`);
  }

  if (measurements.launches.some(({ launch }) => !launch.openedAtSize)) {
    throw new Error("A launch the Mac bench timed didn't open at the bench's window size.");
  }

  return {
    destination: {
      os: measurements.os,
      name: `a ${display.width}x${display.height} window at ${(1000 / display.refreshMs).toFixed(1)} Hz`,
    },
    metrics: readings(measurements, suites),
  };
};
