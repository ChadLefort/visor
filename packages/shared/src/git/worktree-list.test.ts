import { expect, test } from 'bun:test';

import { parseWorktreeList } from './worktree-list';

const LIST = `worktree /work/repo
HEAD 71e0a39c0c4979c1e486787db2b2ed49eb49553d
branch refs/heads/main

worktree /work/feature
HEAD 71e0a39c0c4979c1e486787db2b2ed49eb49553d
branch refs/heads/PROJ-12-feature

worktree /work/loose
HEAD 71e0a39c0c4979c1e486787db2b2ed49eb49553d
detached

worktree /work/gone
HEAD 71e0a39c0c4979c1e486787db2b2ed49eb49553d
branch refs/heads/gone
prunable gitdir file points to non-existent location

`;

test('reads each worktree with its branch and whether its directory is gone', () => {
  expect(parseWorktreeList(LIST)).toEqual([
    { path: '/work/repo', branch: 'main', prunable: false },
    { path: '/work/feature', branch: 'PROJ-12-feature', prunable: false },
    { path: '/work/loose', branch: undefined, prunable: false },
    { path: '/work/gone', branch: 'gone', prunable: true },
  ]);
  expect(parseWorktreeList('')).toEqual([]);
});
