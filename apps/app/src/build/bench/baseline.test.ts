import { expect, it } from 'bun:test';

import baseline from '@visor/app/perf/baseline.json';

import { combineRuns } from './baseline';
import { compareResults } from './compare';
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

it("lets an app's reading move as far as its repeat runs did, and no less than its kind allows", () => {
  const mac = (value: number) => ({
    ...run(),
    machine: { ...run().machine, platform: 'macosx' },
    metrics: [measured('mac step', 'steady', 100), measured('mac step', 'moving', value)],
  });

  const baseline = combineRuns([mac(100), mac(110), mac(105), mac(95), mac(90)]);

  const regresses = (steady: number, moving: number) =>
    compareResults(baseline, {
      ...mac(moving),
      metrics: [measured('mac step', 'steady', steady), measured('mac step', 'moving', moving)],
    }).map(({ regressed }) => regressed);

  expect(regresses(125, 131)).toEqual([false, false]);
  expect(regresses(126, 133)).toEqual([true, true]);
  expect(combineRuns([mac(100), mac(110)]).metrics[1].noise).toBeUndefined();
  expect(
    combineRuns([run(), run(), { ...run(), metrics: [measured('server', 'x', 20)] }]).metrics[0]
      .noise,
  ).toBeUndefined();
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
