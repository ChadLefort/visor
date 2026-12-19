import * as z from 'zod/mini';

import { fallow, readable } from '../check/check-output';
import { ROOT } from '../repo';
import { formatTestOnlyExports, testOnlyExports } from './test-only-exports';

// Tests, fixtures, stories, package exports and scripts make up a bit over two fifths of the files.
// Playwright's `testDir: '.'` once made Fallow take every file for a test, and an entry point is
// never unused, so unused files and exports went unreported with nothing failing.
const MAX_ENTRY_PERCENT = 55;

const ListSchema = z.object({
  file_count: z.number(),
  entry_point_count: z.number(),
  entry_points: z.array(z.object({ path: z.string(), source: z.string() })),
});

const listed = fallow(['list', '--entry-points', '--files', '--format', 'json', '--quiet']);

if (listed.exitCode !== 0) {
  console.error('fallow list failed.');
  process.exit(listed.exitCode || 1);
}

const list = ListSchema.parse(JSON.parse(listed.stdout));
const percent = Math.round((list.entry_point_count / list.file_count) * 100);

if (percent > MAX_ENTRY_PERCENT) {
  const counts = new Map<string, number>();

  for (const { source } of list.entry_points) counts.set(source, (counts.get(source) ?? 0) + 1);

  const largest = [...counts]
    .toSorted(([, a], [, b]) => b - a)
    .slice(0, 3)
    .map(([source, count]) => `${source} (${count})`);

  console.error(
    `Fallow takes ${list.entry_point_count} of ${list.file_count} files (${percent}%) for entry points, more than ${MAX_ENTRY_PERCENT}%, so it can't see what's unused. The most come from ${largest.join(', ')}. Check what changed in that plugin's config.`,
  );
  process.exit(1);
}

const checked = fallow(['dead-code', '--fail-on-issues', '--quiet']);
const findings = checked.stdout.trim();

if (findings) console.log(findings);
else if (checked.exitCode === 0) {
  console.log(`No unused code in ${list.file_count} files, ${percent}% of them entry points.`);
}

const entryExports = (mode: string[]) => {
  const reported = Bun.spawnSync(
    [
      'fallow',
      'dead-code',
      '--include-entry-exports',
      '--unused-exports',
      '--unused-types',
      '--format',
      'json',
      '--quiet',
      ...mode,
    ],
    { cwd: ROOT },
  );

  if (reported.exitCode !== 0 && reported.exitCode !== 1) {
    console.error(readable(reported.stderr.toString()));
    process.exit(reported.exitCode ?? 1);
  }

  return reported.stdout.toString();
};

const testOnly = testOnlyExports(entryExports(['--production']), entryExports([]));

if (testOnly.length > 0) console.error(formatTestOnlyExports(testOnly));

process.exit(checked.exitCode || (testOnly.length > 0 ? 1 : 0));
