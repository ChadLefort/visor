import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { combineRuns, formatSpreads } from './baseline';
import { root } from './build';
import { compareResults, comparisonWarnings, formatComparison } from './compare';
import { watchMachine } from './conditions/conditions';
import { ResultSchema } from './metrics';
import type { Result } from './metrics';
import { runChild, withSignalCleanup } from './process';

const USAGE = `Usage: bun run bench:beside <checkout> [--only groups] [--runs N]

  <checkout>  another checkout of this repo with its packages installed, such as a worktree of main
  --only      the groups to run in both, server,loads,interactions by default
  --runs      how many times to run each, 3 by default`;

type Side = { app: string; results: Result[] };

const runIn = async ({ app, results }: Side, only: string) => {
  const watch = watchMachine(true, console.error);

  try {
    await watch.ready('start');
  } finally {
    watch.stop();
  }

  const printed = await runChild(
    `The bench in ${app}`,
    [process.execPath, 'src/build/bench/cli.ts', '--only', only, '--no-fail'],
    { cwd: app, env: process.env },
  );

  const path = printed.split('\n').find((line) => /^\/.*\/perf\/results\/.*\.json$/.test(line));

  if (!path) throw new Error(`The bench in ${app} wrote no result.`);

  const result = ResultSchema.parse(await Bun.file(path).json());

  console.error(`bench: ${path}, load ${result.machine.load} as it began`);
  results.push(result);
};

export const besideOrder = <T>(sides: readonly [T, T], runs: number): T[] =>
  Array.from({ length: runs }, (_, round) => (round % 2 ? sides.toReversed() : sides)).flat();

const compareCheckouts = async (checkout: string, only: string, runs: number) => {
  const there: Side = { app: join(resolve(checkout), 'apps/app'), results: [] };
  const here: Side = { app: root, results: [] };

  if (there.app === here.app) throw new Error(`${checkout} is this checkout.`);

  for (const side of besideOrder([there, here], runs)) await runIn(side, only);

  const [before, after] = [there, here].map(({ results }) => combineRuns(results));

  for (const [{ results }, combined] of [
    [there, before],
    [here, after],
  ] as const) {
    console.log(
      `\n${combined.sha.slice(0, 12)}, ${runs} runs\n${formatSpreads(results, combined)}`,
    );
  }

  for (const warning of comparisonWarnings(before, after)) console.log(`Warning: ${warning}`);

  console.log(`\n${formatComparison(compareResults(before, after), before.sha.slice(0, 12))}`);
};

if (import.meta.main) {
  await withSignalCleanup(async () => {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        only: { type: 'string', default: 'server,loads,interactions' },
        runs: { type: 'string', default: '3' },
      },
    });
    const runs = Number(values.runs);

    if (positionals.length !== 1 || !Number.isInteger(runs) || runs < 1) throw new Error(USAGE);

    await compareCheckouts(positionals[0], values.only, runs);
  }).catch((error: unknown) => {
    console.error(`bench: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
}
