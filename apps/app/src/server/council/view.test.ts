import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import type { StoredCouncilRun } from './documents';
import { readCouncilView } from './view';
import { createWorkerWorktree, workerPath } from './worktrees';

// Council worktrees commit as the owner, whom git in a test home doesn't know otherwise.
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'Owner',
  GIT_AUTHOR_EMAIL: 'owner@example.com',
  GIT_COMMITTER_NAME: 'Owner',
  GIT_COMMITTER_EMAIL: 'owner@example.com',
});

const cleanup: string[] = [];

afterEach(async () => {
  for (const folder of cleanup.splice(0)) await rm(folder, { recursive: true, force: true });
});

const run = (change: Partial<StoredCouncilRun>): StoredCouncilRun => ({
  id: 'run-1',
  council: 'co-build',
  request: 'change it',
  mode: 'changes',
  phase: 'decide',
  members: [{ role: 'worker', number: 1, slot: 'w1', state: 'done' }],
  reviews: [],
  startedAt: 0,
  body: '$@',
  path: '/councils/co-build.md',
  lineup: {
    mode: 'changes',
    workers: [{ id: 'w1', count: 1 }],
    reviewers: [{ id: 'r1', count: 1 }],
    digest: false,
  },
  coordinator: '5',
  ...change,
});

// Every task it asks about is gone, as a faulted one is.
const read = (stored: StoredCouncilRun) =>
  readCouncilView(
    { doc: async () => ({ runs: [stored] }), task: async () => undefined } as unknown as Tx,
    1 as ConversationId,
  );

test('a pick whose task faulted shows as failed, so the owner can pick again', async () => {
  const council = await read(run({ decision: { choice: 'worker', worker: 1, state: 'running' } }));

  expect(council.runs[0]?.phase).toBe('decide');
  expect(council.runs[0]?.decision).toEqual({
    choice: 'worker',
    worker: 1,
    state: 'failed',
    error: 'Applying stopped before it finished. Pick again.',
  });
});

test("a run whose coordinator faulted shows as failed, and its workers' worktrees go", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-council-faulted-'));
  const primary = join(root, 'repo');

  cleanup.push(root);
  Bun.spawnSync(['git', 'init', '--quiet', primary]);
  await writeFile(join(primary, 'a.txt'), 'one\n');
  Bun.spawnSync(['git', '-C', primary, 'add', '-A']);
  Bun.spawnSync([
    'git',
    '-C',
    primary,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--quiet',
    '-m',
    'first',
  ]);

  const worktree = workerPath(join(root, 'repo.worktrees'), primary, 'run-faulted', 1);

  await createWorkerWorktree({
    primary,
    path: worktree,
    setupFrom: primary,
    setupFiles: [],
    scratch: join(root, 'scratch'),
    passes: join(root, 'passes'),
  });

  const stored = run({
    id: 'run-faulted',
    phase: 'workers',
    primary,
    members: [{ role: 'worker', number: 1, slot: 'w1', state: 'running', worktree }],
  });

  const council = await read(stored);

  expect(council.runs[0]).toMatchObject({
    phase: 'failed',
    error: 'The council stopped before it finished.',
  });
  await eventually(() =>
    stat(worktree).then(
      () => false,
      () => true,
    ),
  );
  await expect(stat(primary)).resolves.toBeDefined();
});
