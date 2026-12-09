import { expect, it } from 'bun:test';

import { timingsLine } from '@visor/shared/build/bench-timings';

import { childMetrics } from './child-timings';

const EXPECTED = {
  paint: { kind: 'frame paint', budget: 2500 },
  tick: { kind: 'frame idle' },
} as const;

const every = Object.keys(EXPECTED).map((name) => ({ name, ms: 1 }));

it('gives each timing its kind, and the ones with a budget their budget', () => {
  expect(childMetrics('frame', `building\n${timingsLine('frame', every)}\n`, EXPECTED)).toEqual([
    { name: 'frame: paint', kind: 'frame paint', value: 1, unit: 'ms', budget: 2500 },
    { name: 'frame: tick', kind: 'frame idle', value: 1, unit: 'ms' },
  ]);
});

it("refuses a timing it doesn't know, a missing one, a missing value and no output", () => {
  expect(() =>
    childMetrics('frame', timingsLine('frame', [...every, { name: 'unknown', ms: 1 }]), EXPECTED),
  ).toThrow('timed unknown, which has no kind or budget');
  expect(() => childMetrics('frame', timingsLine('frame', every.slice(1)), EXPECTED)).toThrow(
    "didn't time paint",
  );
  expect(() =>
    childMetrics(
      'frame',
      `frame timings: ${JSON.stringify([{ name: 'paint', ms: null }])}`,
      EXPECTED,
    ),
  ).toThrow();
  expect(() => childMetrics('frame', 'the build failed', EXPECTED)).toThrow('printed no timings');
  expect(() => childMetrics('endpoint', timingsLine('frame', every), EXPECTED)).toThrow(
    'printed no timings',
  );
});
