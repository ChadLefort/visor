import { changedFiles, ROOT } from '../repo';
import { kotlinLane, macTests, reachesMac } from './lanes';

// oxlint-disable-next-line visor/comments -- GitHub Actions output format
// Prints `kotlin=true mac=false`, a line each, for a GitHub Actions output: whether what changed
// since each job's base reaches it. Without a base, or a diff Git can't make, the job runs.
const [kotlinBase, macBase] = process.argv.slice(2);

const since = (base: string | undefined, reached: (files: string[]) => boolean) => {
  const files = base ? changedFiles(ROOT, base) : undefined;

  return !files || reached(files);
};

const tests = await macTests(ROOT);

console.log(`kotlin=${since(kotlinBase, (files) => kotlinLane(ROOT, files).length > 0)}`);
console.log(`mac=${since(macBase, (files) => reachesMac(ROOT, tests, files))}`);
