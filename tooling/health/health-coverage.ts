import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT, run } from '../repo';
import { testLanes } from '../test-lanes/test-lanes';
import { checkComplexity } from './health';
import { toIstanbul } from './lcov-istanbul';

const COVERAGE = join(ROOT, 'coverage');
const MAP = join(COVERAGE, 'coverage-final.json');
const LCOV = join(COVERAGE, 'lcov.info');

// The main lane of `bun run test`, with its four workers, writing lcov beside it. The heavy lane's
// tests run their code in child processes, which coverage doesn't see, so it's left out.
const [main] = testLanes(4, []);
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
  const file = join(ROOT, path);

  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
};

await Bun.write(MAP, JSON.stringify(await toIstanbul(await Bun.file(LCOV).text(), ROOT, read)));

// Coverage only changes CRAP findings, which health's complexity check reports.
process.exit(checkComplexity(['--coverage', MAP]) || tested);
