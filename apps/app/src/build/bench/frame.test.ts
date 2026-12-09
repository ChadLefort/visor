import { expect, it } from 'bun:test';

import { timingsLine } from '@visor/shared/build/bench-timings';

import { childMetrics } from './child-timings';
import { FRAME_TIMINGS } from './frame';

it('gives each timing its kind, and the promised ones their budgets', () => {
  const every = Object.keys(FRAME_TIMINGS).map((name) => ({ name, ms: 40 }));

  const metrics = childMetrics(
    'frame',
    `building\n${timingsLine('frame', every)}\n`,
    FRAME_TIMINGS,
  );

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
