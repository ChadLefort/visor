import { expect, it } from 'bun:test';

import { FRAME_TIMINGS, FRAME_TIMINGS_LINE, frameMetrics } from './frame';

const output = (timings: { name: string; ms: number }[]) =>
  `building\n${FRAME_TIMINGS_LINE}${JSON.stringify(timings)}\n`;

const every = (ms: number) => Object.keys(FRAME_TIMINGS).map((name) => ({ name, ms }));

it('gives each timing its kind, and the promised ones their budgets', () => {
  const metrics = frameMetrics(output(every(40)));

  expect(metrics).toHaveLength(Object.keys(FRAME_TIMINGS).length);
  expect(metrics.find(({ name }) => name === 'frame: tap to today')).toEqual({
    name: 'frame: tap to today',
    kind: 'frame tap',
    value: 40,
    unit: 'ms',
    budget: 100,
  });
  expect(metrics.find(({ name }) => name === 'frame: idle minute tick')).toEqual({
    name: 'frame: idle minute tick',
    kind: 'frame idle',
    value: 40,
    unit: 'ms',
  });
});

it("refuses a timing it doesn't know, a missing one, a missing value and no output", () => {
  expect(() => frameMetrics(output([...every(1), { name: 'unknown', ms: 1 }]))).toThrow(
    "unknown, which the bench doesn't know",
  );
  expect(() => frameMetrics(output(every(1).slice(1)))).toThrow("didn't time first idle paint");
  expect(() =>
    frameMetrics(`${FRAME_TIMINGS_LINE}${JSON.stringify([{ name: 'first photo', ms: null }])}`),
  ).toThrow();
  expect(() => frameMetrics('the build failed')).toThrow('printed no timings');
});
