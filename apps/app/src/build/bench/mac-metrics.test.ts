import { expect, it } from 'bun:test';

import { macMetrics } from './mac-metrics';
import { ResultSchema } from './metrics';

const REFRESH = 1000 / 144;
const display = { nominalHz: 144, refreshMs: REFRESH, width: 2560, height: 1410 };

const report = (firstFrameMs = 900, contentMs = 1000) => ({
  launch: { firstFrameMs, contentMs, openedAtSize: true },
  display,
});

const steady = Array.from({ length: 100 }, () => REFRESH);

const output = () => ({
  os: 'macOS 27.2.1',
  appBytes: 71_234_567,
  launches: [report(940, 1100), report(900, 1000), report(2000, 2400), report(910, 1010), report()],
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
  frames: {
    ...report(),
    frames: {
      'scroll long chat': [steady, [...steady, REFRESH * 3], steady],
      'scroll heavy chat': [steady],
      'drawer drag': [steady],
      streaming: [steady],
      typing: [steady],
    },
  },
});

it('counts the refreshes a slow frame dropped, and the time it ran over as a hitch', () => {
  const second = Array.from({ length: 141 }, () => REFRESH);
  const measured = output();

  const { metrics } = macMetrics({
    ...measured,
    frames: {
      ...measured.frames,
      frames: {
        ...measured.frames.frames,
        'drawer drag': [[...second, REFRESH * 3]],
        'scroll heavy chat': [[REFRESH * 1.4, REFRESH * 0.6]],
        streaming: [[10, 10, 10, 10, 30]],
      },
    },
  });

  const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));

  expect(values['mac: drawer drag frame p50']).toBeCloseTo(REFRESH);
  expect(values['mac: drawer drag dropped frames']).toBe(2);
  expect(values['mac: drawer drag hitch ratio']).toBeCloseTo(REFRESH * 2);
  expect(values['mac: scroll heavy chat dropped frames']).toBe(0);
  expect(values['mac: scroll heavy chat hitch ratio']).toBe(0);
  expect(values['mac: streaming frame p95']).toBeCloseTo(26);
});

it("keeps each script's median, with the app's size and where it ran", () => {
  const { destination, metrics } = macMetrics(output());
  const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));

  expect(destination).toEqual({ os: 'macOS 27.2.1', name: 'a 2560x1410 window at 144.0 Hz' });
  expect(values).toMatchObject({
    'mac: cold launch': 910,
    'mac: launch to content': 1010,
    'mac: idle cpu': 30,
    'mac: idle cpu occluded': 3,
    'mac: idle wakeups': 60,
    'mac: idle wakeups occluded': 6,
    'mac: memory after browsing': 290 * 1024 ** 2,
    'mac: peak memory while browsing': 310 * 1024 ** 2,
    'mac: scroll long chat dropped frames': 0,
    'mac: streaming hitch ratio': 0,
    'mac: app size': 71_234_567,
  });
  expect(values['mac: drawer drag frame p95']).toBeCloseTo(REFRESH);
  expect(metrics).toHaveLength(8 + 5 * 4 + 1);
  expect(() =>
    ResultSchema.shape.metrics.parse(metrics.map((metric) => ({ ...metric }))),
  ).not.toThrow();
});

it('refuses a run that left a script out or timed a launch at another window size', () => {
  const { streaming: _streaming, ...scrolls } = output().frames.frames;

  expect(() =>
    macMetrics({ ...output(), frames: { ...output().frames, frames: scrolls } }),
  ).toThrow();
  expect(() =>
    macMetrics({
      ...output(),
      launches: [{ ...report(), launch: { ...report().launch, openedAtSize: false } }],
    }),
  ).toThrow("didn't open at the bench's window size");
});
