import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commitScope } from '@visor/shared/diff-scopes';
import { type Ticket } from '@visor/shared/types';

import { linkedWorktree, readWorkspaceDiff } from './diff';

const cleanup: string[] = [];

afterEach(async () => {
  for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const run = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com', ...args],
    { cwd },
  );

  if (run.exitCode !== 0) throw new Error(run.stderr.toString());

  return run.stdout.toString().trim();
};

const commit = async (cwd: string, file: string) => {
  await writeFile(join(cwd, file), `${file}\n`);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-q', '-m', file);
};

// main, then part one, then part two stacked on it, checked out on part two.
const stackedRepo = async () => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'visor-diff-')));

  cleanup.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  await commit(repo, 'base.txt');
  git(repo, 'checkout', '-q', '-b', 'PROJ-1-part-one');
  await commit(repo, 'one.txt');
  git(repo, 'checkout', '-q', '-b', 'PROJ-1-part-two');
  await commit(repo, 'two.txt');

  return repo;
};

const ticket = (workspace: string, results: Ticket['results'] = []): Ticket => ({
  key: 'PROJ-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Two parts',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [],
  results,
  workspace,
  createdAt: '2026-10-26T00:00:00.000Z',
  updatedAt: '2026-10-26T00:00:00.000Z',
});

const changed = (diff: Awaited<ReturnType<typeof readWorkspaceDiff>>) =>
  diff.available ? [...diff.patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((match) => match[1]) : [];

test('against main covers the whole stack; against base only this part', async () => {
  const repo = await stackedRepo();

  await writeFile(
    join(repo, '.git', 'gh-stack'),
    JSON.stringify({
      schemaVersion: 1,
      stacks: [
        {
          trunk: { branch: 'main' },
          branches: [{ branch: 'PROJ-1-part-one' }, { branch: 'PROJ-1-part-two' }],
        },
      ],
    }),
  );

  expect(changed(await readWorkspaceDiff(ticket(repo), 'branch'))).toEqual(['one.txt', 'two.txt']);

  const base = await readWorkspaceDiff(ticket(repo), 'base');

  expect(base).toMatchObject({ available: true, baseBranch: 'PROJ-1-part-one' });
  expect(changed(base)).toEqual(['two.txt']);
});

test('without a stack, the base is the part the ticket finished before this one', async () => {
  const repo = await stackedRepo();

  const earlier: Ticket['results'] = [
    {
      stage: 'babysit',
      outcome: 'returned',
      summary: 'Next part.',
      recordedAt: '2026-10-26T00:00:00.000Z',
      returnedTo: 'implement',
      part: { branch: 'PROJ-1-part-one' },
    },
  ];

  const base = await readWorkspaceDiff(ticket(repo, earlier), 'base');

  expect(base).toMatchObject({ available: true, baseBranch: 'PROJ-1-part-one' });
  expect(changed(base)).toEqual(['two.txt']);
});

test('with no base recorded, it says so instead of guessing', async () => {
  const repo = await stackedRepo();

  expect(await readWorkspaceDiff(ticket(repo), 'base')).toMatchObject({
    available: false,
    reason: 'No base branch is recorded for PROJ-1-part-two. Compare against main instead.',
  });
});

test("after a rebase onto a newer main, against main skips main's new commits", async () => {
  const repo = await stackedRepo();
  const recorded = git(repo, 'rev-parse', 'main');

  git(repo, 'checkout', '-q', 'main');
  await commit(repo, 'later.txt');
  git(repo, 'checkout', '-q', 'PROJ-1-part-one');
  git(repo, 'rebase', '-q', 'main');

  const diff = await readWorkspaceDiff(ticket(repo), 'branch', recorded);

  expect(changed(diff)).toEqual(['one.txt']);
});

test("against main, origin's newer main wins over a local main left behind", async () => {
  const repo = await stackedRepo();
  const old = git(repo, 'rev-parse', 'main');

  git(repo, 'checkout', '-q', 'main');
  await commit(repo, 'later.txt');
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'checkout', '-q', 'PROJ-1-part-one');
  git(repo, 'rebase', '-q', 'main');
  git(repo, 'branch', '-f', 'main', old);

  expect(changed(await readWorkspaceDiff(ticket(repo), 'branch'))).toEqual(['one.txt']);
});

test('the working diff carries changed and untracked files together', async () => {
  const repo = await stackedRepo();

  await writeFile(join(repo, 'two.txt'), 'edited\n');
  await writeFile(join(repo, 'new.txt'), 'new\n');

  const diff = await readWorkspaceDiff(ticket(repo), 'working');

  expect(changed(diff)).toEqual(['two.txt']);
  expect(diff).toMatchObject({
    available: true,
    branch: 'PROJ-1-part-two',
    untracked: ['new.txt'],
  });
});

test("another ticket's branch or a folder inside the checkout has no diff", async () => {
  const repo = await stackedRepo();

  expect(await readWorkspaceDiff({ ...ticket(repo), key: 'PROJ-2' }, 'working')).toMatchObject({
    available: false,
    reason: 'Check out PROJ-2 or PROJ-2-<description> in the worktree to view its diff.',
  });

  // A chat that takes on stages keeps the branch it made, which the item records.
  expect(
    await readWorkspaceDiff(
      {
        ...ticket(repo),
        key: 'chat-5a1e3c2b-8d4f-4a6b-9c0d-1e2f3a4b5c6d',
        branch: 'PROJ-1-part-two',
      },
      'working',
    ),
  ).toMatchObject({ available: true, branch: 'PROJ-1-part-two' });

  await mkdir(join(repo, 'nested'));

  expect(await readWorkspaceDiff(ticket(join(repo, 'nested')), 'working')).toMatchObject({
    available: false,
    reason: 'The worktree must be the Git checkout root.',
  });
});

test('a chat in its folder finds the worktree its agent made for the linked ticket', async () => {
  const repo = await stackedRepo();
  const worktree = `${repo}.worktrees/PROJ-7-cleanup`;

  cleanup.push(`${repo}.worktrees`);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'worktree', 'add', '-q', '-b', 'PROJ-7-cleanup', worktree);
  await writeFile(join(worktree, 'base.txt'), 'changed\n');

  expect(await linkedWorktree(repo, 'PROJ-7')).toBe(await realpath(worktree));
  expect(await linkedWorktree(repo, 'PROJ-8')).toBeUndefined();

  const diff = await readWorkspaceDiff(
    { ...ticket(await realpath(worktree)), kind: 'chat' },
    'working',
  );

  expect(changed(diff)).toEqual(['base.txt']);
});

// The git commands a diff starts, by their arguments after git's own options.
const gitSpawns = () => {
  const { spawn } = Bun;
  const started: string[][] = [];

  Bun.spawn = ((...args: Parameters<typeof spawn>) => {
    const argv = Array.isArray(args[0]) ? args[0] : [];

    if (argv[0] === 'git') started.push(argv.slice(argv.indexOf('core.fsmonitor=false') + 1));

    return spawn(...args);
  }) as typeof spawn;

  return {
    started,
    restore: () => {
      Bun.spawn = spawn;
    },
  };
};

// One of each kind of file the diff treats on its own: changed, renamed, binary, untracked and
// Git-ignored, the rename staged and the rest left in the worktree.
const mixedChanges = async (cwd: string) => {
  await writeFile(join(cwd, '.gitignore'), '*.log\n');
  await writeFile(join(cwd, 'old-name.txt'), 'renamed\n');
  await writeFile(join(cwd, 'image.bin'), new Uint8Array([0, 1, 2, 3]));
  git(cwd, 'add', '.gitignore', 'old-name.txt', 'image.bin');
  git(cwd, 'commit', '-q', '-m', 'kinds');
  await writeFile(join(cwd, 'base.txt'), 'edited\n');
  git(cwd, 'mv', 'old-name.txt', 'new-name.txt');
  await writeFile(join(cwd, 'image.bin'), new Uint8Array([0, 4, 5, 6]));
  await writeFile(join(cwd, 'fresh.txt'), 'fresh\n');
  await writeFile(join(cwd, 'debug.log'), 'ignored\n');
};

// What the working diff of `mixedChanges` reads, as it read before it took fewer git commands.
const MIXED_PATCH = [
  'diff --git a/base.txt b/base.txt',
  'index 9c55835..7663aa7 100644',
  '--- a/base.txt',
  '+++ b/base.txt',
  '@@ -1 +1 @@',
  '-base.txt',
  '+edited',
  'diff --git a/image.bin b/image.bin',
  'index eaf36c1..be900df 100644',
  'Binary files a/image.bin and b/image.bin differ',
  'diff --git a/new-name.txt b/new-name.txt',
  'new file mode 100644',
  'index 0000000..b297ab5',
  '--- /dev/null',
  '+++ b/new-name.txt',
  '@@ -0,0 +1 @@',
  '+renamed',
  'diff --git a/old-name.txt b/old-name.txt',
  'deleted file mode 100644',
  'index b297ab5..0000000',
  '--- a/old-name.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-renamed',
  '',
].join('\n');

const workingDiff = async (item: Ticket) => {
  const spawns = gitSpawns();

  try {
    return { diff: await readWorkspaceDiff(item, 'working'), started: spawns.started };
  } finally {
    spawns.restore();
  }
};

test('the working diff reads every kind of file, in the checkout or a worktree, in five git commands', async () => {
  const repo = await stackedRepo();
  const worktree = `${repo}.worktrees/PROJ-1-other`;

  cleanup.push(`${repo}.worktrees`);
  git(repo, 'worktree', 'add', '-q', '-b', 'PROJ-1-other', worktree, 'main');

  const chat = { kind: 'chat', key: 'chat-5a1e3c2b-8d4f-4a6b-9c0d-1e2f3a4b5c6d' } as const;

  for (const [cwd, branch] of [
    [repo, 'PROJ-1-part-two'],
    [await realpath(worktree), 'PROJ-1-other'],
  ] as const) {
    await mixedChanges(cwd);

    const { diff, started } = await workingDiff(ticket(cwd));

    expect(diff).toEqual({
      available: true,
      scope: 'working',
      patch: MIXED_PATCH,
      branch,
      base: git(cwd, 'rev-parse', 'HEAD'),
      untracked: ['fresh.txt'],
      capturedAt: expect.any(String),
    });
    expect(started.map(([command]) => command)).toEqual([
      'rev-parse',
      'config',
      'diff',
      'ls-files',
      'rev-parse',
    ]);
  }

  // A detached chat checkout reads as no branch, as `git branch --show-current` has it.
  git(worktree, 'checkout', '-q', '--detach');

  const detached = await workingDiff({ ...ticket(await realpath(worktree)), ...chat });

  expect(detached.diff).toMatchObject({ available: true, branch: '', patch: MIXED_PATCH });
  expect(detached.started).toHaveLength(5);
});

test('against a commit, from that very commit to the working tree; an id the checkout lacks is refused', async () => {
  const repo = await stackedRepo();

  // A commit off main that HEAD doesn't have, so where it meets HEAD isn't the commit itself.
  git(repo, 'checkout', '-q', '-b', 'side', 'main');
  await commit(repo, 'side.txt');
  git(repo, 'checkout', '-q', 'PROJ-1-part-two');

  const side = git(repo, 'rev-parse', 'side');

  await writeFile(join(repo, 'two.txt'), 'two, edited\n');

  const diff = await readWorkspaceDiff(ticket(repo), commitScope(side.slice(0, 9)));

  expect(diff).toMatchObject({ available: true, scope: `commit:${side.slice(0, 9)}`, base: side });
  expect(changed(diff)).toEqual(['one.txt', 'two.txt']);

  const patch = diff.available ? diff.patch : '';

  // HEAD lacks the side commit's file, and the working tree's uncommitted edit is in.
  expect(patch).toContain('--- a/side.txt\n+++ /dev/null');
  expect(patch).toContain('+two, edited');

  expect(await readWorkspaceDiff(ticket(repo), commitScope('0123456789abc'))).toEqual({
    available: false,
    scope: 'commit:0123456789abc',
    reason: "0123456789abc isn't a commit in this checkout.",
  });
});
