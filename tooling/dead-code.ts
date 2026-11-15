import { resolve } from 'node:path';

import * as z from 'zod/mini';

const REPO = resolve(import.meta.dir, '..');

// Tests, fixtures, stories, package exports and scripts make up a bit over two fifths of the files.
// Playwright's `testDir: '.'` once made Fallow take every file for a test, and an entry point is
// never unused, so unused files and exports went unreported with nothing failing.
const MAX_ENTRY_PERCENT = 55;

const ListSchema = z.object({
  file_count: z.number(),
  entry_point_count: z.number(),
  entry_points: z.array(z.object({ path: z.string(), source: z.string() })),
});

const listed = Bun.spawnSync(
  ['fallow', 'list', '--entry-points', '--files', '--format', 'json', '--quiet'],
  {
    cwd: REPO,
    stderr: 'inherit',
  },
);

if (listed.exitCode !== 0) {
  console.error('fallow list failed.');
  process.exit(listed.exitCode || 1);
}

const list = ListSchema.parse(JSON.parse(listed.stdout.toString()));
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

// Unused files, exports, types, members and dependencies, import cycles and stale suppressions.
const checked = Bun.spawn(['fallow', 'dead-code', '--fail-on-issues', '--quiet'], {
  cwd: REPO,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
});

process.exit(await checked.exited);
