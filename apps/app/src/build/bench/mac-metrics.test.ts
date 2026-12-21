import { expect, it } from 'bun:test';

import { macMetrics } from './mac-metrics';
import { ResultSchema } from './metrics';

const REFRESH = 1000 / 144;
const display = { nominalHz: 144, refreshMs: REFRESH, width: 2560, height: 1410 };

const launch = (firstFrameMs = 900, contentMs = 1000) => ({
  firstFrameMs,
  contentMs,
  interactiveMs: contentMs + 20,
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

const STEPS = {
  frames: [
    'open conversation',
    'back to chat',
    'vim line keys',
    'vim page keys',
    'drawer toggle',
    'history drawer toggle',
    'open commit',
    'chat sidebar toggle',
    'chat window resize',
    'scroll long chat',
    'scroll long chat slow',
    'scroll heavy chat',
    'scroll heavy chat slow',
    'drawer drag',
    'streaming',
    'typing',
  ],
  shaped: ['handoff', 'design'].flatMap((name) => [
    `open ${name} ticket chat`,
    `scroll ${name} ticket chat`,
    `scroll ${name} ticket chat slow`,
    `streaming ${name} ticket chat`,
  ]),
  places: [
    ...['work', 'chats', 'todos', 'calendar', 'code', 'jira', 'github', 'servers', 'usage'].map(
      (place) => `rail ${place}`,
    ),
    'home sidebar toggle',
    'jira window resize',
    'palette open',
    'palette switch',
    'palette typing',
    'sidebar toggle',
    'sidebar toggle interrupted',
    'tab switch',
  ],
  panes: ['pane divider drag', 'maximize restore', 'pane drag to dock', 'pane focus'],
  code: ['code open file', 'code tab switch', 'code find file'],
  busy: [
    'busy scroll heavy chat',
    'busy typing',
    'busy divider drag',
    'busy maximize restore',
    'busy tab switch',
    'busy drag to dock',
  ],
};

const LISTS = [
  ...['archived chats', 'todos', 'jira', 'github'].map((place) => `scroll ${place} list`),
  'scroll jira ticket',
];

const suite = (names: string[]) => ({
  ...report(),
  steps: Object.fromEntries(names.map((name) => [name, [sample(), sample(), sample()]])),
  failures: {},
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
  suites: Object.fromEntries(Object.entries(STEPS).map(([name, steps]) => [name, suite(steps)])),
});

const lists = { suites: { lists: suite(LISTS) } };

it('counts the refreshes a slow frame dropped, the time it ran over as a hitch, and each stall', () => {
  const second = Array.from({ length: 141 }, () => REFRESH);
  const measured = output();

  measured.suites.frames.steps['drawer drag'] = [sample([...second, REFRESH * 3], [30, 45])];
  measured.suites.frames.steps['scroll heavy chat'] = [sample([REFRESH * 1.4, REFRESH * 0.6])];
  measured.suites.frames.steps.streaming = [sample([10, 10, 10, 10, 30])];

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
    'mac: fresh launch to content': 1500,
    'mac: idle cpu': 30,
    'mac: idle wakeups occluded': 6,
    'mac: memory after browsing': 290 * 1024 ** 2,
    'mac: busy layout restore': 4000,
    'mac: visit jira data': 80,
    'mac: revisit jira api requests': 1,
    'mac: open conversation time': 40,
    'mac: scroll long chat dropped frames': 0,
    'mac: scroll jira list frame p50': REFRESH,
    'mac: app size': 71_234_567,
  });
  expect(metrics.find(({ name }) => name === 'mac: typing worst frame')?.informational).toBe(true);
  expect(
    metrics.find(({ name }) => name === 'mac: typing hitch ratio')?.informational,
  ).toBeUndefined();
  expect(() =>
    ResultSchema.shape.metrics.parse(metrics.map((metric) => ({ ...metric }))),
  ).not.toThrow();
});

it('refuses a run with a failed or missing step, or a launch at another window size', () => {
  const failed = output();
  const missing = output();

  failed.suites.code.failures = { 'code open file': "Code didn't open README.md." };
  delete missing.suites.places.steps['palette typing'];

  expect(() => macMetrics(failed, lists)).toThrow(
    "code: code open file: Code didn't open README.md.",
  );
  expect(() => macMetrics(missing, lists)).toThrow('measured no palette typing');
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
