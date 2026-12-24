import { expect, it } from 'bun:test';

import { ResultSchema } from '../metrics';
import { editorSkipped, macMetrics } from './metrics';
import { formatTargets } from './targets';

const REFRESH = 1000 / 144;
const display = { nominalHz: 144, refreshMs: REFRESH, width: 2560, height: 1410 };

const launch = (firstFrameMs = 900, contentMs = 1000) => ({
  firstFrameMs,
  contentMs,
  interactiveMs: contentMs + 20,
  sidebarMs: contentMs + 200,
  composerMs: contentMs + 300,
  allMountedMs: contentMs + 400,
  longestPassMs: 130,
  openedAtSize: true,
});

const report = (firstFrameMs?: number, contentMs?: number) => ({
  launch: launch(firstFrameMs, contentMs),
  display,
});

const steady = Array.from({ length: 100 }, () => REFRESH);

const sample = (frames = steady, stalls: number[] = [], walls: number[] = [40]) => ({
  frames,
  stalls,
  walls,
});

const step = (samples = [sample(), sample(), sample()], limits: object = {}) => ({
  settles: false,
  answers: false,
  ...limits,
  samples,
});

type Suites = Record<
  string,
  ReturnType<typeof report> & {
    steps: Record<string, ReturnType<typeof step>>;
    failures: Record<string, string>;
  }
>;

const click = (highlight: number, content: number, settled?: number) => ({
  ...sample(),
  phases: {
    highlight: [highlight],
    content: [content],
    ...(settled === undefined ? {} : { settled: [settled] }),
  },
});

const clicked = (work = [click(REFRESH, 60, 200)]) => ({
  ...report(),
  navigation: { work: { first: click(REFRESH, 300, 900), again: work } },
  failures: {},
  footprint: 420 * 1024 ** 2,
});

const suites = (): Suites => ({
  frames: {
    ...report(),
    steps: {
      'open conversation': step(undefined, { settles: true, timeBudget: 1300 }),
      'scroll heavy chat': step(undefined, { hitchBudget: 350 }),
      'drawer drag': step(),
      typing: step([sample(steady, [], [REFRESH])], { answers: true, timeBudget: 150 }),
    },
    failures: {},
  },
  code: { ...report(), steps: { 'code open file': step() }, failures: {} },
});

const memory = (megabytes: number) => ({
  app: megabytes * 1024 ** 2,
  helpers: 200 * 1024 ** 2,
  processes: 7,
});

const browser = () => ({
  startMs: 900,
  openMs: [300, 200, 250],
  switchMs: [20, 30],
  loadMs: [80],
  toolsMs: 700,
  divider: sample(),
  openMemory: memory(300),
  toolsMemory: memory(340),
  cycledMemory: memory(310),
  closedMemory: memory(290),
});

const output = () => ({
  os: 'macOS 27.2.1',
  appBytes: 71_234_567,
  launches: [report(940, 1100), report(900, 1000), report(2000, 2400), report(910, 1010), report()],
  fresh: [report(1200, 1500)],
  idle: {
    ...report(),
    idle: {
      visible: [40, 20, 30].map((cpuMs) => ({ cpuMs, wakeups: cpuMs * 2 })),
      running: [300, 200, 250].map((cpuMs) => ({ cpuMs, wakeups: cpuMs })),
      occluded: [4, 2, 3].map((cpuMs) => ({ cpuMs, wakeups: cpuMs * 2 })),
    },
  },
  browse: [300, 280, 290].map((megabytes) => ({
    ...report(),
    browse: { footprint: megabytes * 1024 ** 2, peak: (megabytes + 20) * 1024 ** 2 },
  })),
  visits: [
    {
      ...report(),
      visits: Object.fromEntries(
        [
          'home',
          'chats',
          'ticket',
          'heavy chat',
          'calendar',
          'todos',
          'jira',
          'github',
          'code',
        ].map((screen) => {
          const visit = { ...sample(), contentMs: 12, dataMs: 80, requests: 3 };

          return [screen, { first: visit, again: [{ ...visit, dataMs: 20, requests: 1 }] }];
        }),
      ),
    },
  ],
  busyLaunches: [{ ...report(), busy: { layoutMs: 4000, cpuMs: 300, footprint: 500 * 1024 ** 2 } }],
  relaunches: [{ ...report(), relaunch: { shownMs: 700 } }],
  paneRelaunches: [{ ...report(), relaunch: { shownMs: 900 } }],
  navigation: [clicked()],
  busyNavigation: [clicked([click(REFRESH, 90)])],
  soak: {
    ...report(),
    soak: { before: 300 * 1024 ** 2, after: 312 * 1024 ** 2, rounds: [310, 320] },
  },
  browser: { ...report(), browser: browser() },
  browserUnblocked: { ...report(), browser: browser() },
  suites: suites(),
});

const lists = {
  suites: { lists: { ...report(), steps: { 'scroll jira list': step() }, failures: {} } },
};

const metric = (measurements: unknown, name: string) =>
  macMetrics(measurements, lists).metrics.find((each) => each.name === `mac: ${name}`);

it('counts the refreshes a slow frame dropped, the time it ran over as a hitch, and each stall', () => {
  const second = Array.from({ length: 141 }, () => REFRESH);
  const measured = output();

  const { steps } = measured.suites.frames;

  steps['drawer drag'] = step([sample([...second, REFRESH * 3], [30, 45])]);
  steps['scroll heavy chat'] = step([sample([REFRESH * 1.4, REFRESH * 0.6])]);
  steps.streaming = step([sample([10, 10, 10, 10, 30])]);

  const values = Object.fromEntries(
    macMetrics(measured, lists).metrics.map(({ name, value }) => [name, value]),
  );

  expect(values['mac: drawer drag frame p50']).toBeCloseTo(REFRESH);
  expect(values['mac: drawer drag dropped frames']).toBe(2);
  expect(values['mac: drawer drag hitch ratio']).toBeCloseTo(REFRESH * 2);
  expect(values['mac: drawer drag worst frame']).toBeCloseTo(REFRESH * 3);
  expect(values['mac: drawer drag hangs']).toBe(2);
  expect(values['mac: scroll heavy chat dropped frames']).toBe(0);
  expect(values['mac: scroll heavy chat hitch ratio']).toBe(0);
  expect(values['mac: streaming frame p95']).toBeCloseTo(26);
});

it("keeps each reading's median, with the app's size and where it ran", () => {
  const { destination, metrics } = macMetrics(output(), lists);
  const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));

  expect(destination).toEqual({ os: 'macOS 27.2.1', name: 'a 2560x1410 window at 144.0 Hz' });
  expect(values).toMatchObject({
    'mac: cold launch': 910,
    'mac: launch to content': 1010,
    'mac: launch to interactive': 1030,
    'mac: launch to sidebar': 1210,
    'mac: launch to all mounted': 1410,
    'mac: launch longest pass': 130,
    'mac: fresh launch to composer': 1800,
    'mac: fresh launch to content': 1500,
    'mac: relaunch into chat shown': 700,
    'mac: relaunch into panes shown': 900,
    'mac: relaunch into panes longest pass': 130,
    'mac: idle cpu': 30,
    'mac: cpu beside a working chat': 250,
    'mac: idle wakeups occluded': 6,
    'mac: memory after browsing': 290 * 1024 ** 2,
    'mac: busy layout restore': 4000,
    'mac: visit jira data': 80,
    'mac: revisit jira api requests': 1,
    'mac: open conversation time': 40,
    'mac: scroll heavy chat dropped frames': 0,
    'mac: scroll jira list frame p50': REFRESH,
    'mac: app size': 71_234_567,
  });
  expect(() =>
    ResultSchema.shape.metrics.parse(metrics.map((metric) => ({ ...metric }))),
  ).not.toThrow();
});

it("holds each reading to what the app says of its step, and gates only a step that doesn't settle", () => {
  expect(metric(output(), 'typing time')).toMatchObject({ budget: 150, target: REFRESH });
  expect(metric(output(), 'typing time')?.informational).toBeUndefined();
  expect(metric(output(), 'typing worst frame')?.informational).toBe(true);
  expect(metric(output(), 'scroll heavy chat hitch ratio')).toMatchObject({
    budget: 350,
    target: 0,
  });
  expect(metric(output(), 'open conversation time')).toMatchObject({
    budget: 1300,
    informational: true,
  });
  expect(metric(output(), 'open conversation time')?.target).toBeUndefined();
});

it('says a step within its budget still misses the refresh, though its median sample held it', () => {
  const measured = output();
  const { steps } = measured.suites.frames;

  steps['drawer drag'] = step([sample(), sample(), sample([...steady, REFRESH * 4])]);
  steps.typing = step([sample(steady, [], [REFRESH * 3])], { answers: true, timeBudget: 150 });

  const report = formatTargets(macMetrics(measured, lists).metrics);
  const row = (name: string) => report.split('\n').find((line) => line.startsWith(`${name} `));

  expect(report).toStartWith('4 of 6 steps hold');
  expect(row('drawer drag')).toEndWith('DROPS FRAMES');
  expect(row('typing')).toEndWith('LATE ANSWER');
  expect(row('scroll heavy chat')).toEndWith('-');
});

it('tells a first click from a later one, over every launch, and gates only what repeats', () => {
  const measured = output();

  measured.navigation = [
    clicked([click(10, 60, 200), click(20, 80, 300)]),
    clicked([click(30, 100, 400)]),
  ];

  expect(metric(measured, 'click work to highlight')).toMatchObject({ value: 20, target: REFRESH });
  expect(metric(measured, 'click work to highlight')?.informational).toBeUndefined();
  expect(metric(measured, 'click work to content')?.value).toBe(80);
  expect(metric(measured, 'click work to settled')).toMatchObject({
    value: 300,
    informational: true,
  });
  expect(metric(measured, 'first click work to content')).toMatchObject({
    value: 300,
    informational: true,
  });
  expect(metric(measured, 'busy click work to content')?.value).toBe(90);
  expect(metric(measured, 'busy click work to settled')).toBeUndefined();
});

it('fails a comparison when going back to the last chat takes longer to settle', () => {
  const measured = output();

  Object.assign(measured.navigation[0].navigation, {
    'back to the last chat': { again: [click(REFRESH, 60, 200)] },
  });

  const settled = metric(measured, 'click back to the last chat to settled');

  expect(settled?.value).toBe(200);
  expect(settled?.informational).toBeUndefined();
  expect(metric(measured, 'memory with chats open')?.value).toBe(420 * 1024 ** 2);
});

it('names the steps that failed, and refuses an empty suite or a launch at another window size', () => {
  const failed = output();
  const empty = output();

  const unclicked = output();

  Object.assign(unclicked.navigation[0].failures, { work: "1 clicks weren't taken." });
  failed.suites.code.failures = { 'code open file': "Code didn't open README.md." };
  empty.suites.code.steps = {};

  expect(macMetrics(failed, lists).failed).toEqual([
    "code: code open file: Code didn't open README.md.",
  ]);
  expect(macMetrics(unclicked, lists).failed).toContain("click work: 1 clicks weren't taken.");
  expect(() => macMetrics(empty, lists)).toThrow('no steps in code');
  expect(() =>
    macMetrics(
      {
        ...output(),
        launches: [{ ...report(), launch: { ...launch(), openedAtSize: false } }],
      },
      lists,
    ),
  ).toThrow("didn't open at the bench's window size");
});

it("counts the browser's processes with the app, and what repeated use left behind", () => {
  expect(metric(output(), 'browser memory with its tabs open')?.value).toBe(500 * 1024 ** 2);
  expect(metric(output(), 'browser without uBlock open tab')?.value).toBe(250);
  expect(metric(output(), 'memory kept from 2 rounds of use')?.value).toBe(12 * 1024 ** 2);
});

it('shows what drawing a step cost the render server, which no comparison fails on', () => {
  const measured = output();
  const drawn = { ...sample(), readings: { 'render server cpu': 120, 'gpu use': 30 } };

  measured.suites.frames.steps['drawer drag'] = step([drawn, drawn]);

  expect(metric(measured, 'drawer drag render server cpu')).toMatchObject({
    value: 120,
    informational: true,
  });
  expect(metric(output(), 'drawer drag render server cpu')).toBeUndefined();
});

it('says why the editor check was skipped, and nothing when it ran', () => {
  expect(editorSkipped({ suites: { editor: { skipped: 'No Accessibility.' } } })).toBe(
    'No Accessibility.',
  );
  expect(editorSkipped({ suites: { editor: { editor: { passed: 30 } } } })).toBeUndefined();
});
