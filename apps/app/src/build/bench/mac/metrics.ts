import * as z from 'zod/mini';

import { measured, median, percentile } from '../metrics';
import type { Kind, Metric } from '../metrics';

const LaunchSchema = z.object({
  firstFrameMs: z.number(),
  contentMs: z.number(),
  interactiveMs: z.number(),
  sidebarMs: z.number(),
  composerMs: z.number(),
  allMountedMs: z.number(),
  longestPassMs: z.number(),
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

type Report = z.infer<typeof ReportSchema>;

const LaunchesSchema = z.array(ReportSchema).check(z.minLength(1));

const IdleWindowsSchema = z
  .array(z.object({ cpuMs: z.number(), wakeups: z.number() }))
  .check(z.minLength(1));

const SampleSchema = z.object({
  frames: z.array(z.number()).check(z.minLength(2)),
  stalls: z.array(z.number()),
  walls: z.array(z.number()),
  readings: z.optional(z.object({ 'render server cpu': z.number(), 'gpu use': z.number() })),
});

const SoakSchema = z.object({
  before: z.number(),
  after: z.number(),
  rounds: z.array(z.number()).check(z.minLength(1)),
});

const MemorySchema = z.object({ app: z.number(), helpers: z.number(), processes: z.number() });

const BrowserSchema = z.object({
  startMs: z.number(),
  openMs: z.array(z.number()).check(z.minLength(1)),
  switchMs: z.array(z.number()).check(z.minLength(1)),
  loadMs: z.array(z.number()).check(z.minLength(1)),
  toolsMs: z.number(),
  divider: SampleSchema,
  openMemory: MemorySchema,
  toolsMemory: MemorySchema,
  cycledMemory: MemorySchema,
  closedMemory: MemorySchema,
});

type Browser = z.infer<typeof BrowserSchema>;

const BrowserReportSchema = z.object({ ...ReportSchema.shape, browser: BrowserSchema });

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

const PHASES = ['highlight', 'content', 'settled'] as const;

const ClickSchema = z.object({
  ...SampleSchema.shape,
  phases: z.object({
    highlight: z.array(z.number()).check(z.minLength(1)),
    content: z.array(z.number()).check(z.minLength(1)),
    settled: z.optional(z.array(z.number())),
  }),
});

type Click = z.infer<typeof ClickSchema>;

const NavigationSchema = z
  .array(
    z.object({
      ...ReportSchema.shape,
      navigation: z.record(
        z.string(),
        z.object({
          first: z.optional(ClickSchema),
          again: z.array(ClickSchema).check(z.minLength(1)),
        }),
      ),
      failures: z.record(z.string(), z.string()),
      footprint: z.number(),
    }),
  )
  .check(z.minLength(1));

type Navigation = z.infer<typeof NavigationSchema>;

// oxlint-disable-next-line visor/comments -- the Mac app writes these fields
// `BenchLimits` in apps/macos/VisorMac/Bench/BenchSuites.swift says what holds a step's samples to what.
const StepSchema = z.object({
  settles: z.boolean(),
  answers: z.boolean(),
  hitchBudget: z.optional(z.number()),
  timeBudget: z.optional(z.number()),
  samples: z.array(SampleSchema).check(z.minLength(1)),
});

type Step = z.infer<typeof StepSchema>;

const SuiteSchema = z.object({
  ...ReportSchema.shape,
  steps: z.record(z.string(), StepSchema),
  failures: z.record(z.string(), z.string()),
});

const SuitesSchema = z.record(z.string(), SuiteSchema);

type Suites = z.infer<typeof SuitesSchema>;

const RelaunchesSchema = z
  .array(z.object({ ...ReportSchema.shape, relaunch: z.object({ shownMs: z.number() }) }))
  .check(z.minLength(1));

const MeasurementsSchema = z.object({
  os: z.string(),
  appBytes: z.number(),
  launches: LaunchesSchema,
  fresh: LaunchesSchema,
  idle: z.object({
    ...ReportSchema.shape,
    idle: z.object({
      visible: IdleWindowsSchema,
      running: IdleWindowsSchema,
      occluded: IdleWindowsSchema,
    }),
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
  relaunches: RelaunchesSchema,
  paneRelaunches: RelaunchesSchema,
  visits: z.array(VisitsSchema).check(z.minLength(1)),
  navigation: NavigationSchema,
  busyNavigation: NavigationSchema,
  soak: z.object({ ...ReportSchema.shape, soak: SoakSchema }),
  browser: BrowserReportSchema,
  browserUnblocked: BrowserReportSchema,
  suites: SuitesSchema,
});

// The list steps run against a demo of their own, started with --long-lists.
const ListsSchema = z.object({ suites: SuitesSchema });

const EditorSchema = z.object({
  suites: z.object({ editor: z.object({ skipped: z.optional(z.string()) }) }),
});

export const editorSkipped = (written: unknown) =>
  EditorSchema.parse(written).suites.editor.skipped;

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
  { name: 'frame p50', kind: 'mac frame', stat: 'p50', gates: true, target: 'refresh' },
  { name: 'frame p95', kind: 'mac frame', stat: 'p95', gates: false, target: 'refresh' },
  { name: 'worst frame', kind: 'mac worst', stat: 'worst', gates: false, target: 'refresh' },
  { name: 'dropped frames', kind: 'mac dropped', stat: 'dropped', gates: false, target: 'none' },
  { name: 'hitch ratio', kind: 'mac hitch', stat: 'hitch', gates: true, target: 'none' },
  { name: 'hangs', kind: 'mac hangs', stat: 'hangs', gates: false, target: 'none' },
] as const satisfies {
  name: string;
  kind: Kind;
  stat: Stat;
  gates: boolean;
  target: 'refresh' | 'none';
}[];

const mac = (kind: Kind, name: string, values: number[], budget?: number) =>
  measured(kind, `mac: ${name}`, median(values), budget);

const shown = (metric: Metric): Metric => ({ ...metric, informational: true });

const drawnReadings = (name: string, samples: Sample[]) => {
  const drawn = samples.flatMap(({ readings }) => readings ?? []);

  if (!drawn.length) return [];

  return [
    shown(
      mac(
        'mac render',
        `${name} render server cpu`,
        drawn.map((each) => each['render server cpu']),
      ),
    ),
    shown(
      mac(
        'mac gpu',
        `${name} gpu use`,
        drawn.map((each) => each['gpu use']),
      ),
    ),
  ];
};

const soakReadings = ({ before, after, rounds }: z.infer<typeof SoakSchema>) => [
  mac('mac memory', `memory after ${rounds.length} rounds of use`, [after]),
  mac('mac memory', `memory kept from ${rounds.length} rounds of use`, [after - before]),
];

const MEMORIES = [
  ['with its tabs open', 'openMemory'],
  ['with developer tools', 'toolsMemory'],
  ['after opening and closing tabs', 'cycledMemory'],
  ['with one tab left', 'closedMemory'],
] as const;

const browserReadings = (prefix: string, { browser, display }: { browser: Browser } & Report) => [
  shown(mac('mac timing', `${prefix} first start`, [browser.startMs])),
  shown(mac('mac step', `${prefix} open tab`, browser.openMs)),
  shown(mac('mac step', `${prefix} switch tab`, browser.switchMs)),
  shown(mac('mac step', `${prefix} reload page`, browser.loadMs)),
  shown(mac('mac step', `${prefix} open developer tools`, [browser.toolsMs])),
  shown(
    mac('mac hitch', `${prefix} divider drag hitch ratio`, [
      sampleStats(browser.divider, display.refreshMs).hitch,
    ]),
  ),
  ...MEMORIES.flatMap(([when, key]) => [
    mac('mac memory', `${prefix} memory ${when}`, [browser[key].app + browser[key].helpers]),
  ]),
  shown(measured('mac dropped', `mac: ${prefix} processes`, browser.openMemory.processes)),
];

const stepReadings = (name: string, step: Step, refreshMs: number): Metric[] => {
  const { samples, settles, answers, hitchBudget, timeBudget } = step;
  const stats = samples.map((sample) => sampleStats(sample, refreshMs));
  const values = (stat: Stat) => stats.map((each) => each[stat]);
  const timed = samples.every(({ walls }) => walls.length);
  const gated = (metric: Metric, gates = true) => (gates && !settles ? metric : shown(metric));

  return [
    ...STEP_READINGS.map(({ name: reading, kind, stat, gates, target }) =>
      gated(
        {
          ...mac(
            kind,
            `${name} ${reading}`,
            values(stat),
            stat === 'hitch' ? hitchBudget : undefined,
          ),
          target: target === 'refresh' ? refreshMs : 0,
        },
        gates,
      ),
    ),
    {
      ...shown(
        measured(
          'mac dropped',
          `mac: ${name} samples with dropped frames`,
          values('dropped').filter((dropped) => dropped > 0).length,
        ),
      ),
      target: 0,
    },
    ...(timed
      ? [
          gated({
            ...mac('mac step', `${name} time`, values('wall'), timeBudget),
            ...(answers ? { target: refreshMs } : {}),
          }),
        ]
      : []),
    ...drawnReadings(name, samples),
  ];
};

const suiteReadings = (suites: Suites) =>
  Object.values(suites).flatMap(({ steps, display }) =>
    Object.entries(steps).flatMap(([name, step]) => stepReadings(name, step, display.refreshMs)),
  );

const LAUNCH_READINGS = [
  { name: 'launch to content', kind: 'mac timing', mark: 'contentMs' },
  { name: 'launch to interactive', kind: 'mac timing', mark: 'interactiveMs' },
  { name: 'launch to sidebar', kind: 'mac timing', mark: 'sidebarMs' },
  { name: 'launch to composer', kind: 'mac timing', mark: 'composerMs' },
  { name: 'launch to all mounted', kind: 'mac timing', mark: 'allMountedMs' },
  { name: 'launch longest pass', kind: 'mac worst', mark: 'longestPassMs' },
] as const satisfies { name: string; kind: Kind; mark: keyof Report['launch'] }[];

const launchReadings = (prefix: string, launches: Report[]) => [
  mac(
    'mac timing',
    prefix ? `${prefix} launch` : 'cold launch',
    launches.map(({ launch }) => launch.firstFrameMs),
  ),
  ...LAUNCH_READINGS.map(({ name, kind, mark }) =>
    mac(
      kind,
      prefix ? `${prefix} ${name}` : name,
      launches.map(({ launch }) => launch[mark]),
    ),
  ),
];

const relaunchReadings = (name: string, launches: Measurements['relaunches']) => [
  mac(
    'mac timing',
    `${name} shown`,
    launches.map(({ relaunch }) => relaunch.shownMs),
  ),
  mac(
    'mac timing',
    `${name} to all mounted`,
    launches.map(({ launch }) => launch.allMountedMs),
  ),
  mac(
    'mac worst',
    `${name} longest pass`,
    launches.map(({ launch }) => launch.longestPassMs),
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
    'cpu beside a working chat',
    idle.running.map(({ cpuMs }) => cpuMs),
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
  ...relaunchReadings('relaunch into chat', measurements.relaunches),
  ...relaunchReadings('relaunch into panes', measurements.paneRelaunches),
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
  ...navigationReadings('', measurements.navigation),
  mac(
    'mac memory',
    'memory with chats open',
    measurements.navigation.map(({ footprint }) => footprint),
  ),
  ...navigationReadings('busy ', measurements.busyNavigation),
  ...suiteReadings(suites),
  ...soakReadings(measurements.soak.soak),
  ...browserReadings('browser', measurements.browser),
  ...browserReadings('browser without uBlock', measurements.browserUnblocked),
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
  Object.keys(launches[0].visits).flatMap((screen) => {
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

// A chat left a moment ago is the one click whose settling says something: whether its rows were still there.
const RETURN = 'click back to the last chat';

const clickReadings = (name: string, clicks: Click[], refreshMs: number, gates: boolean) =>
  PHASES.flatMap((phase) => {
    const values = clicks.flatMap(({ phases }) => phases[phase] ?? []);

    if (!values.length) return [];

    const reading = {
      ...mac('mac step', `${name} to ${phase}`, values),
      ...(phase === 'highlight' ? { target: refreshMs } : {}),
    };

    return [gates && (phase !== 'settled' || name === RETURN) ? reading : shown(reading)];
  });

const navigationReadings = (prefix: string, launches: Navigation) => {
  const { refreshMs } = launches[0].display;

  return Object.keys(launches[0].navigation).flatMap((name) => {
    const seen = launches.map(({ navigation }) => navigation[name]);

    if (seen.some((clicks) => !clicks)) throw new Error(`Visor Bench didn't always click ${name}.`);

    const first = seen.flatMap((clicks) => clicks.first ?? []);
    const again = seen.flatMap((clicks) => clicks.again);

    return [
      ...clickReadings(`${prefix}first click ${name}`, first, refreshMs, false),
      ...clickReadings(`${prefix}click ${name}`, again, refreshMs, true),
      shown({
        ...mac(
          'mac hitch',
          `${prefix}click ${name} hitch ratio`,
          again.map((click) => sampleStats(click, refreshMs).hitch),
        ),
        target: 0,
      }),
    ];
  });
};

const failures = (suites: Suites) =>
  Object.entries(suites).flatMap(([suite, { failures: failed }]) =>
    Object.entries(failed).map(([step, reason]) => `${suite}: ${step}: ${reason}`),
  );

/** Readings from what the Mac bench wrote, and what it wrote for the list steps against their own demo. */
export const macMetrics = (written: unknown, lists: unknown) => {
  const measurements = MeasurementsSchema.parse(written);
  const suites = { ...measurements.suites, ...ListsSchema.parse(lists).suites };
  const { display } = measurements.launches[0];

  const failed = [
    ...failures(suites),
    ...[...measurements.navigation, ...measurements.busyNavigation].flatMap((launched) =>
      Object.entries(launched.failures).map(([name, reason]) => `click ${name}: ${reason}`),
    ),
  ];

  const empty = Object.keys(suites).filter(
    (suite) =>
      !Object.keys(suites[suite].steps).length && !Object.keys(suites[suite].failures).length,
  );

  if (empty.length) throw new Error(`Visor Bench measured no steps in ${empty.join(', ')}.`);

  if (measurements.launches.some(({ launch }) => !launch.openedAtSize)) {
    throw new Error("A launch the Mac bench timed didn't open at the bench's window size.");
  }

  return {
    destination: {
      os: measurements.os,
      name: `a ${display.width}x${display.height} window at ${(1000 / display.refreshMs).toFixed(1)} Hz`,
    },
    metrics: readings(measurements, suites),
    failed,
  };
};
