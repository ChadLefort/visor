import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { branchExists } from '@visor/cli-shared/features/worktrees/git';
import { runCreateBranchStep } from '@visor/cli-shared/views/worktrees/CreateBranchStep';
import { execa } from 'execa';

let repo: string;

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), 'visor-create-branch-'));
  await execa('git', ['init', '-q', '-b', 'main', repo]);
  await writeFile(join(repo, 'README.md'), 'hi\n');
  await execa('git', ['add', '.'], { cwd: repo });
  await execa('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], {
    cwd: repo,
  });
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
});

const step = async (branchName: string, baseRef = 'main') => {
  const outcome: { created: boolean; error?: string } = { created: false };

  await runCreateBranchStep({
    repo,
    branchName,
    baseRef,
    onCreated: () => {
      outcome.created = true;
    },
    onError: (error) => {
      outcome.error = error;
    },
  });

  return outcome;
};

it('creates the branch, or carries on with one that already exists', async () => {
  expect(await step('feature')).toEqual({ created: true });
  expect(await branchExists(repo, 'feature')).toBe(true);
  expect(await step('feature')).toEqual({ created: true });
});

it('reports a bad name or a base git cannot find, and creates nothing', async () => {
  expect(await step('bad..name')).toEqual({
    created: false,
    error: 'Invalid git branch name: bad..name',
  });
  expect((await step('orphan', 'missing-base')).error).toBeTruthy();
  expect(await branchExists(repo, 'orphan')).toBe(false);
});
