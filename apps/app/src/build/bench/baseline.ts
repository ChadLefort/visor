import {
  allowance,
  assertMeasurementContract,
  assertMetricMetadata,
  environmentDifferences,
  formatValue,
  median,
  table,
} from './metrics';
import type { Metric, Result } from './metrics';

const valuesOf = (results: Result[], name: string) =>
  results.flatMap((result) => result.metrics.find((metric) => metric.name === name)?.value ?? []);

export const combineRuns = (results: Result[]): Result => {
  const latest = results.at(-1);

  if (!latest) {
    throw new Error('A baseline needs at least one run.');
  }

  for (const result of results) {
    assertMeasurementContract(result);
  }

  for (const result of results) {
    const differences = environmentDifferences(latest.machine, result.machine);

    if (differences.length) {
      throw new Error(`Incompatible bench environments: ${differences.join(', ')}.`);
    }

    if (result.contractVersion !== latest.contractVersion) {
      throw new Error('Incompatible measurement contract across baseline runs.');
    }

    const metrics = new Map(result.metrics.map((metric) => [metric.name, metric]));

    if (
      metrics.size !== latest.metrics.length ||
      latest.metrics.some(({ name }) => !metrics.has(name))
    ) {
      throw new Error('Baseline runs have different required metrics.');
    }

    for (const metric of latest.metrics) {
      const earlier = metrics.get(metric.name);

      if (earlier) {
        assertMetricMetadata(earlier, metric);
      }
    }

    if (result.sha !== latest.sha || result.sourceFingerprint !== latest.sourceFingerprint) {
      throw new Error(
        'A baseline cannot combine different source fingerprints or commits. Measure the same working tree each time.',
      );
    }
  }

  return {
    ...latest,
    machine: { ...latest.machine, load: Math.max(...results.map(({ machine }) => machine.load)) },
    dirty: results.some((result) => result.dirty),
    durationMs: Math.round(median(results.map((result) => result.durationMs))),
    runs: results.length,
    // A budget lives with the measuring code, so the baseline keeps only what was measured.
    metrics: latest.metrics.map(({ budget: _budget, ...metric }): Metric => ({
      ...metric,
      value: median(valuesOf(results, metric.name)),
    })),
  };
};

const percentOf = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(1)}%` : '-';

/**
 * Each metric's spread across repeat runs, max minus min, beside the change its tolerance allows
 * from the median. A spread near the allowance means a comparison could flag noise.
 */
export const formatSpreads = (results: Result[]) =>
  table([
    ['metric', 'median', 'spread', '% of median', 'tolerance', '% of median', 'uses', ''],
    ...(results.at(-1)?.metrics ?? []).map(({ name, kind, unit }) => {
      const values = valuesOf(results, name);
      const middle = median(values);
      const spread = Math.max(...values) - Math.min(...values);
      const allowed = allowance(kind, middle);
      const used = spread / allowed;

      return [
        name,
        formatValue(middle, unit),
        formatValue(spread, unit),
        percentOf(spread, middle),
        formatValue(allowed, unit),
        percentOf(allowed, middle),
        `${(used * 100).toFixed(0)}%`,
        used >= 1 ? 'NOISY' : used >= 0.5 ? 'tight' : '',
      ];
    }),
  ]);
