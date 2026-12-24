import { isSkippedLine } from '@visor/shared/build/skipped';

import { changedFiles, ROOT } from '../repo';
import {
  affectedLanes,
  componentTests,
  kotlinLane,
  laneOptions,
  lanesOf,
  macTests,
  repositoryTests,
  runsEverything,
  shardLanes,
  startedTests,
  swiftLane,
  testLanes,
  testsNamingPaths,
} from './lanes';
import type { LaneOptions } from './lanes';

const usage =
  'Usage: bun tooling/test-lanes/test-lanes.ts --parallel=N [--update-timings | --changed [base] | --mac] [--shard=I/N]';

const chooseLanes = async (cwd: string, { parallel, flags, changed, mac }: LaneOptions) => {
  const components = await componentTests(cwd);

  if (mac) return lanesOf(parallel, await macTests(cwd), components);

  if (!changed) return testLanes(parallel, flags, components);

  const files = changedFiles(cwd, changed);

  if (!files) {
    console.error(`Git could not compare the checkout with ${changed}.`);
    process.exit(2);
  }

  const everything = runsEverything(cwd, files);

  if (everything.length) {
    console.log(`Every test depends on ${everything.join(', ')}, so all of them run.`);

    return [
      ...testLanes(parallel, flags, components),
      ...kotlinLane(cwd, files),
      ...swiftLane(files),
    ];
  }

  const started = startedTests(cwd, await testsNamingPaths(cwd, components), files);

  return [
    ...affectedLanes(parallel, changed, components, await repositoryTests(cwd), started),
    ...kotlinLane(cwd, files),
    ...swiftLane(files),
  ];
};

const runScript = async (script: string) => {
  const child = Bun.spawn([process.execPath, 'run', script], {
    cwd: ROOT,
    stdio: ['inherit', 'pipe', 'inherit'],
  });

  const decoder = new TextDecoder();
  let output = '';

  for await (const chunk of child.stdout) {
    process.stdout.write(chunk);
    output += decoder.decode(chunk, { stream: true });
  }

  const skipped = output.split('\n').filter(isSkippedLine);

  return { code: await child.exited, skipped };
};

const runTests = (args: string[]) =>
  Bun.spawn([process.execPath, 'test', ...args], {
    cwd: ROOT,
    stdio: ['inherit', 'inherit', 'inherit'],
  }).exited;

const options = laneOptions(process.argv.slice(2));

if (!options) {
  console.error(usage);
  process.exit(2);
}

let failed = 0;
const notRun: string[] = [];

const chosen = await chooseLanes(ROOT, options);
const lanes = options.shard ? shardLanes(chosen, options.shard) : chosen;

for (const { name, args, script } of lanes) {
  const command = script ? ['run', script] : ['test', ...args];

  console.log(`\n${name} lane: bun ${command.join(' ')}\n`);

  const { code, skipped } = script
    ? await runScript(script)
    : { code: await runTests(args), skipped: [] };

  notRun.push(...skipped.map((line) => `${name} lane didn't run: ${line}`));

  if (code !== 0) failed = code;
}

if (notRun.length) console.log(`\n${notRun.join('\n')}`);

process.exit(failed);
