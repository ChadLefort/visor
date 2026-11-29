import { expect, it } from 'bun:test';

import baseline from '@visor/app/perf/baseline.json';

import { combineRuns } from './baseline';
import { CONTRACT_VERSION, measured, ResultSchema } from './metrics';

const run = () => ({
  ...ResultSchema.parse(baseline),
  contractVersion: CONTRACT_VERSION,
  runs: 1,
  metrics: [measured('server', 'x', 10)],
});

it('combines repeat runs into their median', () => {
  const first = run();
  const second = { ...run(), metrics: [measured('server', 'x', 20)] };

  expect(combineRuns([first, second]).metrics[0].value).toBe(15);
});

it('combines dirty and busy runs while retaining their conditions', () => {
  const dirty = { ...run(), dirty: true };
  const busy = { ...run(), machine: { ...run().machine, load: 1000 } };
  const combined = combineRuns([busy, dirty]);

  expect(combined.dirty).toBe(true);
  expect(combined.machine.load).toBe(1000);
});

it('rejects different source trees', () => {
  const first = run();

  for (const changed of [
    { ...run(), sourceFingerprint: 'other' },
    { ...run(), sha: 'other' },
  ]) {
    expect(() => combineRuns([first, changed])).toThrow('different source');
  }
});

it('refuses incomplete metrics and changed measurement contracts', () => {
  const first = run();

  expect(() => combineRuns([first, { ...run(), metrics: [] }])).toThrow('no metrics');
  expect(() =>
    combineRuns([first, { ...run(), metrics: [measured('server', 'other', 1)] }]),
  ).toThrow('different required metrics');
  expect(() => combineRuns([first, { ...run(), metrics: [measured('render', 'x', 1)] }])).toThrow(
    'metadata changed',
  );
  expect(() => combineRuns([first, { ...run(), contractVersion: 1 }])).toThrow(
    'Incompatible measurement contract',
  );
});
