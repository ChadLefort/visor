import { printedTimings } from '@visor/shared/build/bench-timings';
import type { TimedBench } from '@visor/shared/build/bench-timings';

import { measured } from './metrics';
import type { Kind, Metric } from './metrics';

export type ExpectedTimings = Record<string, { kind: Kind; budget?: number }>;

export const childMetrics = (
  bench: TimedBench,
  output: string,
  expected: ExpectedTimings,
): Metric[] => {
  const timings = printedTimings(bench, output);

  if (!timings) throw new Error(`The ${bench} bench printed no timings:\n${output.slice(-2000)}`);

  const timed = new Set(timings.map(({ name }) => name));
  const untimed = Object.keys(expected).filter((name) => !timed.has(name));

  if (untimed.length) throw new Error(`The ${bench} bench didn't time ${untimed.join(', ')}.`);

  return timings.map(({ name, ms }) => {
    if (!Object.hasOwn(expected, name)) {
      throw new Error(`The ${bench} bench timed ${name}, which has no kind or budget.`);
    }

    return measured(expected[name].kind, `${bench}: ${name}`, ms, expected[name].budget);
  });
};
