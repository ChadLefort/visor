import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lockedWorktreeRefusal, worktreeRecord } from './worktree-record.node';

let root: string;
let worktree: string;
let record: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'visor-worktree-record-'));
  worktree = join(root, 'tree');
  record = join(root, 'repo', '.git', 'worktrees', 'tree');
  await mkdir(worktree);
  await mkdir(record, { recursive: true });
  await writeFile(join(worktree, '.git'), `gitdir: ${record}\n`);
  await writeFile(join(record, 'commondir'), '../..\n');
  await writeFile(join(record, 'config.worktree'), '');
});

afterEach(async () => {
  if (process.platform === 'darwin') Bun.spawnSync(['chflags', '-R', 'nouchg', root]);

  await rm(root, { recursive: true, force: true });
});

test('finds the record behind a full or relative link, and none for a plain folder', async () => {
  expect(await worktreeRecord(worktree)).toBe(record);

  await writeFile(join(worktree, '.git'), 'gitdir: ../repo/.git/worktrees/tree\n');

  expect(await worktreeRecord(worktree)).toBe(record);
  expect(await worktreeRecord(root)).toBeUndefined();
});

test('a worktree with read-only Git files is not a locked one', async () => {
  await chmod(join(record, 'commondir'), 0o444);

  expect(await lockedWorktreeRefusal(worktree)).toBeUndefined();
});

test.if(process.platform === 'darwin').each([
  ["the worktree's link", () => join(worktree, '.git')],
  ['its common directory', () => join(record, 'commondir')],
  ['its own settings', () => join(record, 'config.worktree')],
])('refuses when devvm locked %s', async (_, locked) => {
  Bun.spawnSync(['chflags', 'uchg', locked()]);

  expect(await lockedWorktreeRefusal(worktree)).toContain('devvm git-protect off');
});
