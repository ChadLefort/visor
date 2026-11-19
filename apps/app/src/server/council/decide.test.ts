import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import type { Runtime } from './coordinator';
import { land } from './decide';
import type { StoredCouncilRun } from './documents';
import type { CouncilDependencies } from './sources';

const cleanup: string[] = [];

afterEach(async () => {
  for (const folder of cleanup.splice(0)) await rm(folder, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync([
    'git',
    '-C',
    cwd,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    '-c',
    'commit.gpgsign=false',
    ...args,
  ]);

  if (result.exitCode) throw new Error(result.stderr.toString());

  return result.stdout.toString();
};

// A primary with one commit, and a worker's saved change to it.
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-council-land-'));
  const patch = join(root, 'worker-1.patch');

  cleanup.push(root);
  git(root, 'init', '--quiet', 'repo');

  const primary = join(root, 'repo');

  await writeFile(join(primary, 'a.txt'), 'one\n');
  git(primary, 'add', '-A');
  git(primary, 'commit', '--quiet', '-m', 'first');
  await writeFile(join(primary, 'a.txt'), 'one\ntwo\n');
  await writeFile(patch, git(primary, 'diff', 'HEAD'));
  git(primary, 'checkout', '--', 'a.txt');

  return { primary, patch };
};

test("a worker's changes land once, then the run goes on from `finish`, which a restart resumes", async () => {
  const { primary, patch } = await fixture();

  const run = {
    id: 'run-1',
    council: 'co-build',
    request: 'change it',
    mode: 'changes',
    phase: 'decide',
    members: [
      {
        role: 'worker',
        number: 1,
        slot: 'w1',
        state: 'done',
        patch,
        diff: { added: 1, removed: 0, files: 1 },
      },
    ],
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
    primary,
    decision: { choice: 'worker', worker: 1, state: 'running' },
  } satisfies StoredCouncilRun;

  const doc = { runs: [run] };
  const committed: unknown[] = [];

  const runtime = {
    conversationId: 'conversation',
    snapshot: async () => doc,
    commit: async (change: (tx: unknown) => Promise<unknown>) => {
      committed.push(await change({ doc: async () => doc }));
    },
    conversation: () => {
      throw new Error('The message saying what landed belongs to `finish`.');
    },
  } as unknown as Runtime;

  await land({} as CouncilDependencies, runtime, run.id, BACKGROUND_CONTEXT);

  expect(await readFile(join(primary, 'a.txt'), 'utf8')).toBe('one\ntwo\n');
  expect(committed).toEqual([{ status: 'running', checkpoint: { phase: 'finish' } }]);
  expect(run.phase).toBe('decide');
});
