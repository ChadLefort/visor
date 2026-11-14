import { join, resolve } from 'node:path';

import { Bench } from 'tinybench';

import { measured, type Metric } from './metrics';

// The repository root: benchmarks sit beside their source in the app and the packages.
const root = resolve(import.meta.dir, '../../../../..');

type Benchmarks = Record<string, () => unknown>;

const isBenchmarks = (value: unknown): value is Benchmarks =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every((benchmark) => typeof benchmark === 'function');

// Each benchmark runs in two rounds, and the lower p50 counts: a moment of other work on the
// machine slows one round, not both.
const ROUNDS = 2;

const loadBenchmarks = async () => {
  const all: Benchmarks = {};

  for await (const path of new Bun.Glob('{apps,packages}/*/src/**/*.bench.ts').scan({
    cwd: root,
  })) {
    const { benchmarks }: { benchmarks?: unknown } = await import(join(root, path));

    if (!isBenchmarks(benchmarks)) throw new Error(`${path} must export a benchmarks record.`);

    Object.assign(all, benchmarks);
  }

  return all;
};

const runRound = async (benchmarks: Benchmarks) => {
  const bench = new Bench({ time: 500, warmupTime: 200 });

  for (const [name, benchmark] of Object.entries(benchmarks)) bench.add(name, benchmark);

  await bench.run();

  return bench;
};

/**
 * Runs every `*.bench.ts` beside the code it measures. Each exports `benchmarks`, a record of
 * functions that return what they compute, named `area: what`. One that returns a promise is timed
 * until it settles.
 */
export const runMicroBenchmarks = async (): Promise<{ metrics: Metric[]; table: string }> => {
  const benchmarks = await loadBenchmarks();
  const rounds: Bench[] = [];

  for (let round = 0; round < ROUNDS; round += 1) rounds.push(await runRound(benchmarks));

  const metrics = Object.keys(benchmarks).map((name) => {
    const p50s = rounds.map((bench) => {
      const result = bench.getTask(name)?.result;

      if (result?.state !== 'completed')
        throw new Error(`${name} didn't finish: ${result?.state}.`);

      return result.latency.p50;
    });

    // tinybench measures milliseconds; microseconds read better at this scale.
    return measured('micro', `micro: ${name}`, Math.min(...p50s) * 1000);
  });

  const rows = rounds[rounds.length - 1].table().flatMap((row) => (row ? [row] : []));

  return { metrics, table: Bun.inspect.table(rows, { colors: false }) };
};
