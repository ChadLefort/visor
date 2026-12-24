import { appLane } from './history';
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

// oxlint-disable-next-line visor/comments -- Student's t, one-sided 99%, by runs minus one
// How many standard deviations past the middle of a few runs the next one stays under 99 times in
// 100: many for three runs, which say little about how far a reading moves, and fewer for more.
const NOISE_FACTORS = [6.96, 4.54, 3.75, 3.36, 3.14, 3, 2.9, 2.82];
const NOISE_RUNS = 3;

const noiseOf = (values: number[]) => {
  if (values.length < NOISE_RUNS) return undefined;

  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const squares = values.reduce((total, value) => total + (value - mean) ** 2, 0);
  const deviation = Math.sqrt(squares / (values.length - 1));
  const factor = NOISE_FACTORS[Math.min(values.length - NOISE_RUNS, NOISE_FACTORS.length - 1)];

  return deviation ? factor * deviation * Math.sqrt(1 + 1 / values.length) : undefined;
};

const assertComparable = (latest: Result, result: Result) => {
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
};

export const combineRuns = (results: Result[]): Result => {
  const latest = results.at(-1);

  if (!latest) {
    throw new Error('A baseline needs at least one run.');
  }

  for (const result of results) {
    assertMeasurementContract(result);
  }

  for (const result of results) {
    assertComparable(latest, result);
  }

  return {
    ...latest,
    machine: { ...latest.machine, load: Math.max(...results.map(({ machine }) => machine.load)) },
    dirty: results.some((result) => result.dirty),
    durationMs: Math.round(median(results.map((result) => result.durationMs))),
    runs: results.length,
    // A budget lives with the measuring code, so the baseline keeps only what was measured.
    metrics: latest.metrics.map(({ budget: _budget, target: _target, ...metric }): Metric => {
      const values = valuesOf(results, metric.name);
      const noise = appLane(latest.machine.platform) && noiseOf(values);

      return { ...metric, value: median(values), ...(noise ? { noise } : {}) };
    }),
  };
};

const percentOf = (part: number, whole: number) =>
  whole ? `${((part / whole) * 100).toFixed(1)}%` : '-';

const spreadFlag = (used: number, blind: boolean) => {
  if (blind || used >= 1) return 'NOISY';

  return used >= 0.5 ? 'tight' : '';
};

/**
 * Each metric's spread across repeat runs, max minus min, beside the change its tolerance allows
 * from the median. A spread near the allowance means a comparison could flag noise.
 */
export const formatSpreads = (results: Result[], combined: Result) =>
  table([
    ['metric', 'median', 'spread', '% of median', 'tolerance', '% of median', 'uses', ''],
    ...combined.metrics.map((metric) => {
      const { name, unit, value: middle } = metric;
      const values = valuesOf(results, name);
      const spread = Math.max(...values) - Math.min(...values);
      const allowed = allowance(metric);
      const used = spread / allowed;

      return [
        name,
        formatValue(middle, unit),
        formatValue(spread, unit),
        percentOf(spread, middle),
        formatValue(allowed, unit),
        percentOf(allowed, middle),
        `${(used * 100).toFixed(0)}%`,
        spreadFlag(used, metric.noise === allowed && allowed > middle / 2),
      ];
    }),
  ]);
