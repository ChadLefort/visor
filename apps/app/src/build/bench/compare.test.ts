import { expect, it } from 'bun:test';

import { combineRuns } from './baseline';
import { compareResults, comparisonWarnings, formatComparison } from './compare';
import { CONTRACT_VERSION, measured, ResultSchema } from './metrics';
import type { Kind, Metric, Result } from './metrics';

const result = (metrics: Metric[]): Result => ({
  contractVersion: CONTRACT_VERSION,
  sha: 'abc',
  dirty: false,
  sourceFingerprint: 'clean',
  date: '2026-11-07T00:00:00.000Z',
  machine: {
    host: 'mac',
    platform: 'darwin',
    arch: 'arm64',
    cpu: 'M1',
    cores: 8,
    memoryGB: 16,
    os: 'darwin',
    bun: '1.4.4',
    load: 1,
  },
  durationMs: 1,
  runs: 1,
  metrics,
});

const regressed = (kind: Kind, before: number, after: number) =>
  compareResults(result([measured(kind, 'x', before)]), result([measured(kind, 'x', after)]))[0]
    .regressed;

it('holds bundle bytes to a 1 KB allowance', () => {
  expect(regressed('bundle', 500_000, 501_024)).toBe(false);
  expect(regressed('bundle', 500_000, 501_025)).toBe(true);
});

it('allows stream bytes 10%', () => {
  expect(regressed('stream bytes', 100_000, 110_000)).toBe(false);
  expect(regressed('stream bytes', 100_000, 110_001)).toBe(true);
});

it('allows timings 20% or their floor, whichever is larger', () => {
  expect(regressed('lcp', 600, 720)).toBe(false);
  expect(regressed('lcp', 600, 721)).toBe(true);
  // A 1 ms read doubling stays inside the server's 2 ms floor.
  expect(regressed('server', 1, 2)).toBe(false);
});

it('shows an informational metric past its tolerance, and fails it only past its budget', () => {
  const step = (value: number) => ({
    ...measured('mac step', 'mac: rail jira time', value, 300),
    informational: true,
  });

  const compared = (value: number) =>
    compareResults(
      result([measured('mac step', 'mac: rail jira time', 100)]),
      result([step(value)]),
    )[0];

  expect(compared(250)).toMatchObject({ regressed: false, noted: true });
  expect(formatComparison([compared(250)], 'before')).toContain('worse (informational)');
  expect(compared(350)).toMatchObject({ regressed: true, overBudget: 300 });
});

it('never calls an improvement a regression', () => {
  expect(regressed('lcp', 600, 100)).toBe(false);
  expect(regressed('lighthouse score', 0.8, 1)).toBe(false);
});

it('regresses a Lighthouse score that drops more than five points', () => {
  expect(regressed('lighthouse score', 0.9, 0.85)).toBe(false);
  expect(regressed('lighthouse score', 0.95, 0.9)).toBe(false);
  expect(regressed('lighthouse score', 0.9, 0.84)).toBe(true);
});

it('fails a metric past its budget, whatever it was before', () => {
  const [within, over, unmeasured] = [
    compareResults(
      result([measured('endpoint', 'x', 4)]),
      result([measured('endpoint', 'x', 4.5, 5)]),
    ),
    compareResults(
      result([measured('endpoint', 'x', 30)]),
      result([measured('endpoint', 'x', 30, 5)]),
    ),
    compareResults(
      result([measured('server', 'y', 1)]),
      result([measured('endpoint', 'x', 30, 5)]),
    ),
  ];

  expect(within[0]).toMatchObject({ regressed: false });
  expect(within[0].overBudget).toBeUndefined();
  expect(over[0]).toMatchObject({ regressed: true, overBudget: 5 });
  expect(unmeasured[0]).toMatchObject({ regressed: true, overBudget: 5 });
  expect(formatComparison(over, 'baseline')).toContain('OVER BUDGET (5.00 ms)');
});

it('keeps budgets out of a baseline', () => {
  const [metric] = combineRuns([result([measured('endpoint', 'x', 4, 5)])]).metrics;

  expect(metric).toEqual(measured('endpoint', 'x', 4));
});

it('fails removed metrics and keeps new ones visible', () => {
  const before = result([measured('server', 'old', 1)]);
  const after = result([measured('server', 'new', 1)]);

  expect(compareResults(before, after).map(({ name, regressed }) => [name, regressed])).toEqual([
    ['new', false],
    ['old', true],
  ]);
});

it('reports missing optional rankings as gone while still requiring fixed metrics', () => {
  const before = result([
    measured('bundle', 'bundle: total js', 100_000),
    measured('bundle', 'bundle: /chat js', 50_000),
    { ...measured('bundle', 'bundle: chunk smaller', 5000), optional: true },
    { ...measured('server', 'server: ranked request', 10), optional: true },
  ]);

  const after = result([measured('bundle', 'bundle: total js', 90_000)]);
  const changes = compareResults(before, after);

  expect(changes.map(({ name, regressed }) => [name, regressed])).toEqual([
    ['bundle: total js', false],
    ['bundle: /chat js', true],
    ['bundle: chunk smaller', false],
    ['server: ranked request', false],
  ]);
  expect(formatComparison(changes, 'baseline')).toMatch(/bundle: chunk smaller.*gone\s*\n/);
  expect(ResultSchema.parse(before).metrics[2]).toMatchObject({ optional: true });
  expect(compareResults(before, after, ['bundle']).map(({ name }) => name)).not.toContain(
    'server: ranked request',
  );
});

it('still compares optional metrics that remain in the ranking', () => {
  const chunk = { ...measured('bundle', 'bundle: chunk growing', 5000), optional: true };

  expect(compareResults(result([chunk]), result([{ ...chunk, value: 10_000 }]))[0].regressed).toBe(
    true,
  );
});

it('requires every metric in selected groups, including render in server', () => {
  const before = result([
    measured('bundle', 'bundle: total js', 1),
    measured('server', 'server: dashboard p50', 1),
    measured('render', 'render: /chat html', 1),
  ]);

  const after = result([measured('server', 'server: dashboard p50', 1)]);

  expect(
    compareResults(before, after, ['server'])
      .filter(({ regressed }) => regressed)
      .map(({ name }) => name),
  ).toEqual(['render: /chat html']);
  expect(() => compareResults(before, after, ['loads'])).toThrow('no required metrics for loads');
});

it('refuses empty results and duplicate names while comparing older contracts', () => {
  const before = result([measured('server', 'x', 1)]);

  expect(() => compareResults(before, result([]))).toThrow('no metrics');
  expect(() => compareResults(result([]), before)).toThrow('no metrics');
  expect(
    compareResults(before, { ...before, contractVersion: CONTRACT_VERSION - 1 })[0].regressed,
  ).toBe(false);
  expect(() => compareResults(before, result([...before.metrics, ...before.metrics]))).toThrow(
    'Duplicate metric names',
  );
});

it('lists changed metric kinds and units as not comparable', () => {
  const before = result([measured('server', 'x', 1)]);

  for (const metric of [measured('render', 'x', 100), measured('bundle', 'x', 5000)]) {
    const changes = compareResults(before, result([metric]));

    expect(changes[0].regressed).toBe(false);
    expect(formatComparison(changes, 'baseline')).toContain('not comparable');
  }

  expect(() =>
    compareResults(before, result([{ ...before.metrics[0], value: Number.NaN }])),
  ).toThrow();
  expect(ResultSchema.safeParse(result([{ ...before.metrics[0], unit: 'B' }])).success).toBe(false);
});

it('compares and aggregates across hostname changes', () => {
  const before = result([measured('server', 'x', 1)]);
  const after = { ...before, machine: { ...before.machine, host: 'renamed' } };

  expect(compareResults(before, after)[0].regressed).toBe(false);
  expect(combineRuns([before, after]).runs).toBe(2);
});

for (const [field, value] of Object.entries({
  platform: 'linux',
  arch: 'x64',
  cpu: 'AMD',
  cores: 16,
  bun: 'other',
})) {
  it(`compares across ${field} differences but keeps aggregation homogeneous`, () => {
    const before = result([measured('server', 'x', 1)]);
    const after = { ...before, machine: { ...before.machine, [field]: value } };

    expect(compareResults(before, after)[0].regressed).toBe(false);
    expect(() => combineRuns([before, after])).toThrow(`Incompatible bench environments: ${field}`);
  });
}

it('names the metrics nothing holds', () => {
  const before = result([measured('mac step', 'mac: known', 100)]);

  const after = result([
    measured('mac step', 'mac: known', 100),
    measured('mac step', 'mac: budgeted', 100, 300),
    measured('mac step', 'mac: alone', 100),
  ]);

  expect(comparisonWarnings(before, after)).toEqual([
    expect.stringMatching(/slower: mac: alone\.$/),
  ]);
  expect(comparisonWarnings(before, before)).toEqual([]);
});
