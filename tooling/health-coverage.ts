import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import manifest from '../package.json';
import { toIstanbul } from './lcov-istanbul';
import { laneOptions, testLanes } from './test-lanes';

const REPO = resolve(import.meta.dir, '..');
const COVERAGE = join(REPO, 'coverage');
const MAP = join(COVERAGE, 'coverage-final.json');
const LCOV = join(COVERAGE, 'lcov.info');

const run = async (command: string[]) => {
  const child = Bun.spawn(command, {
    cwd: REPO,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });

  const interrupt = () => child.kill('SIGINT');

  process.once('SIGINT', interrupt);

  try {
    return await child.exited;
  } finally {
    process.removeListener('SIGINT', interrupt);
  }
};

// The main lane of `bun run test`, writing lcov beside it. The heavy lane's tests run their code
// in child processes, which coverage doesn't see, so it's left out.
const options = laneOptions(manifest.scripts.test.split(' ').slice(2));

if (!options) throw new Error('package.json runs the tests in a way this script does not know.');

const [main] = testLanes(options.parallel, options.flags);
const testArgs = main?.args ?? [];

// A run that dies early must not leave the last run's lcov to be scored.
rmSync(LCOV, { force: true });

const tested = await run([
  process.execPath,
  'test',
  ...testArgs,
  '--coverage',
  '--coverage-reporter=lcov',
  `--coverage-dir=${COVERAGE}`,
]);

if (!existsSync(LCOV)) {
  console.error('The tests wrote no coverage.');
  process.exit(tested || 1);
}

// Slow tests can time out under coverage; a few failures barely move the map, so score it anyway.
if (tested !== 0) {
  console.error('Some tests failed, so the coverage may understate what is tested.');
}

const read = (path: string) => {
  const file = join(REPO, path);

  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};

await Bun.write(MAP, JSON.stringify(await toIstanbul(await Bun.file(LCOV).text(), REPO, read)));

// Coverage only changes CRAP findings, which the first of health's two runs reports.
const healthArgs = manifest.scripts.health.split(' && ')[0]!.split(' ').slice(2);
const health = await run(['fallow', 'health', ...healthArgs, '--coverage', MAP]);

process.exit(health || tested);
