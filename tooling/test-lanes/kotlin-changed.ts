import { changedFiles, ROOT } from '../repo';
import { kotlinLane } from './test-lanes';

// oxlint-disable-next-line visor/comments -- GitHub Actions output format
// Prints `kotlin=true` or `kotlin=false` for a GitHub Actions output: whether what changed since the
// base reaches the frame's Kotlin tests. Without a base, or a diff Git can't make, they run.
const [base] = process.argv.slice(2);
const files = base ? changedFiles(ROOT, base) : undefined;

console.log(`kotlin=${!files || kotlinLane(ROOT, files).length > 0}`);
