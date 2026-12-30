import { afterEach, expect, test } from 'bun:test';

import { readCommitFile, readFileDiff } from './diffs';
import { commitIn, gitAt, makeRepo, removeRepos, setGitIdentity, writeIn } from './repo.fixture';
import { gitIn } from './run';
import type { Git } from './run';

setGitIdentity();

afterEach(removeRepos);

test('readFileDiff reads a non-empty untracked file against /dev/null', async () => {
  const { path } = await makeRepo();

  await writeIn(path, 'notes.md', 'hello\nworld\n');

  const diff = await readFileDiff(gitIn(path), 'notes.md', 'unstaged');

  expect(diff.path).toBe('notes.md');
  expect(diff.binary).toBe(false);
  expect(diff.hunks).toHaveLength(1);
  expect(diff.patch).toContain('+hello\n+world');
});

test('readFileDiff returns no hunks for an empty untracked file in a real repo', async () => {
  const { path } = await makeRepo();

  await writeIn(path, 'empty.txt', '');

  const diff = await readFileDiff(gitIn(path), 'empty.txt', 'unstaged');

  expect(diff).toMatchObject({ path: 'empty.txt', binary: false, hunks: [] });
});

test('readFileDiff accepts exit code 0 with empty stdout from git diff --no-index', async () => {
  const fakeGit: Git = {
    ...gitIn('/repo'),
    run: async () => ({
      ok: true,
      code: 0,
      signal: null,
      overLimit: false,
      stdout: '',
      stderr: '',
    }),
    read: async (args) => (args[0] === 'ls-files' ? 'empty.txt\0' : ''),
  };

  expect(await readFileDiff(fakeGit, 'empty.txt', 'unstaged')).toEqual({
    path: 'empty.txt',
    patch: '',
    head: '',
    binary: false,
    hunks: [],
  });
});

test('readCommitFile shows a renamed file against its old name, and refuses one the commit left alone', async () => {
  const { path } = await makeRepo({ 'old.md': 'one\ntwo\nthree\n', 'other.md': 'same\n' });

  gitAt(path, 'mv', 'old.md', 'new.md');

  const id = await commitIn(path, 'Rename', { 'new.md': 'one\ntwo\nthree\nfour\n' });
  const { patch } = await readCommitFile(gitIn(path), id, 'new.md');

  expect(patch).toContain('rename from old.md');
  expect(patch).toContain('+four');
  await expect(readCommitFile(gitIn(path), id, 'other.md')).rejects.toThrow('does not change');
});
