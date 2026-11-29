import { join, resolve } from 'node:path';

import { Bench } from 'tinybench';

import { measured } from './metrics';
import type { Metric } from './metrics';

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
    const loaded: unknown = await import(join(root, path));

    const benchmarks =
      typeof loaded === 'object' && loaded !== null && 'benchmarks' in loaded
        ? loaded.benchmarks
        : undefined;

    if (!isBenchmarks(benchmarks)) {
      throw new Error(`${path} must export a benchmarks record.`);
    }

    Object.assign(all, benchmarks);
  }

  return all;
};

const runRound = async (benchmarks: Benchmarks) => {
  const bench = new Bench({ time: 500, warmupTime: 200 });

  for (const [name, benchmark] of Object.entries(benchmarks)) {
    bench.add(name, benchmark);
  }

  await bench.run();

  return bench;
};

export const runMicroBenchmarks = async (): Promise<{ metrics: Metric[]; table: string }> => {
  const benchmarks = await loadBenchmarks();
  const rounds: Bench[] = [];

  for (let round = 0; round < ROUNDS; round += 1) {
    rounds.push(await runRound(benchmarks));
  }

  const metrics = Object.keys(benchmarks).map((name) => {
    const p50s = rounds.map((bench) => {
      const result = bench.getTask(name)?.result;

      if (result?.state !== 'completed') {
        throw new Error(`${name} didn't finish: ${result?.state}.`);
      }

      return result.latency.p50;
    });

    return measured('micro', `micro: ${name}`, Math.min(...p50s) * 1000);
  });

  const rows = (rounds.at(-1)?.table() ?? []).flatMap((row) => (row ? [row] : []));

  return { metrics, table: Bun.inspect.table(rows, { colors: false }) };
};
