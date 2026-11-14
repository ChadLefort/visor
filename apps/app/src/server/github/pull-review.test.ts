import { expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createPullReview, patchStats } from './pull-review';

const file = (path: string, added: string[], removed: string[] = []) =>
  [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${removed.length} +1,${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join('\n');

const patch = [
  file(
    'src/big.ts',
    Array.from({ length: 300 }, (_, index) => `line ${index}`),
  ),
  file('src/busy.ts', ['one']),
  file('db/migrations/0004_users.sql', ['ALTER TABLE users ADD email text;'], ['-- old note']),
  file('src/server/route.ts', ['export const route = 1;']),
  file('bun.lock', ['lock']),
].join('\n');

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', ...args], {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_NAME: 'Fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.com',
    },
  });

it('counts lines per file, even removed lines that look like headers', () => {
  expect(patchStats(patch)).toContainEqual({
    path: 'db/migrations/0004_users.sql',
    additions: 1,
    deletions: 1,
  });
});

it('ranks migrations and public API first, then churn, then size, leaving lockfiles out', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pull-review-'));

  try {
    git(folder, 'init', '-q');

    for (const round of [1, 2, 3]) {
      await writeFile(join(folder, 'busy.ts'), String(round));
      git(folder, 'add', '.');
      git(folder, 'commit', '-qm', `round ${round}`);
    }

    // The checkout is a plain folder here, so the busy file's path matches at its root.
    const review = createPullReview(
      { readPullDiff: async () => ({ patch: patch.replaceAll('src/busy.ts', 'busy.ts') }) },
      async () => [{ path: folder, name: 'app', color: 'default', icon: 'auto' }],
    );

    const { hotSpots, truncated } = await review('owner/app', 7);

    expect(hotSpots.map(({ path }) => path)).toEqual([
      'db/migrations/0004_users.sql',
      'src/server/route.ts',
      'src/big.ts',
      'busy.ts',
    ]);
    expect(hotSpots[0]?.reasons).toEqual(['migration']);
    expect(hotSpots[3]).toMatchObject({ commits: 3, reasons: ['3 commits in six months'] });
    expect(truncated).toBe(false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('ranks without churn when no single project holds the repository', async () => {
  const review = createPullReview({ readPullDiff: async () => ({ patch }) }, async () => []);

  expect((await review('owner/app', 7)).hotSpots.every(({ commits }) => commits === 0)).toBe(true);
});
