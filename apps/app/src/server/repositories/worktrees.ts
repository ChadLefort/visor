import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import type { Worktree } from '@visor/shared/projects/repositories';

import { captureGit } from '~/server/processes/git';

const LIST_TIMEOUT = 5000;
const REMOVE_TIMEOUT = 120_000;

// The checkout's own entry comes first; a bare, detached or missing worktree has no branch to offer.
const parseWorktrees = (list: string) =>
  list
    .split('\n\n')
    .slice(1)
    .flatMap((entry) => {
      const path = /^worktree (.+)$/m.exec(entry)?.[1];
      const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1];

      return path && branch && !/^prunable/m.test(entry) ? [{ path, branch }] : [];
    });

// oxlint-disable-next-line visor/comments
// Git touches a worktree's index and HEAD in its own directory under the repository's .git as it's
// used, so the newer of the two says when that was.
const usedAt = async (path: string) => {
  const link = await readFile(join(path, '.git'), 'utf8').catch(() => '');
  const gitdir = /^gitdir: (.+)$/m.exec(link)?.[1]?.trim();

  if (!gitdir) return undefined;

  const directory = isAbsolute(gitdir) ? gitdir : resolve(path, gitdir);

  const times = await Promise.all(
    ['index', 'HEAD'].map((file) =>
      stat(join(directory, file)).then(
        ({ mtimeMs }) => mtimeMs,
        () => 0,
      ),
    ),
  );

  const newest = Math.max(...times);

  return newest ? new Date(newest).toISOString() : undefined;
};

export const listWorktrees = async (
  repository: string,
  ticketOf?: (branch: string) => Promise<string | undefined>,
): Promise<Worktree[]> => {
  const result = await captureGit(['worktree', 'list', '--porcelain'], {
    cwd: repository,
    timeout: LIST_TIMEOUT,
  }).catch(() => /* A repository git can't read has no worktrees to offer. */ undefined);

  if (!result?.ok) return [];

  const worktrees = await Promise.all(
    parseWorktrees(result.stdout).map(async ({ path, branch }) => {
      const [ticket, used] = await Promise.all([ticketOf?.(branch), usedAt(path)]);

      return { path, branch, ...(ticket ? { ticket } : {}), ...(used ? { usedAt: used } : {}) };
    }),
  );

  return worktrees.sort((a, b) => (b.usedAt ?? '').localeCompare(a.usedAt ?? ''));
};

export const projectWorktrees = async (projects: readonly string[]) => {
  const lists = await Promise.all(projects.map((path) => listWorktrees(path)));

  return lists.flat().map(({ path }) => path);
};

const removing = async (args: readonly string[]) => {
  const result = await captureGit(args, { timeout: REMOVE_TIMEOUT });

  if (!result.ok) throw new Error(result.stderr.trim().split('\n')[0] || 'git failed.');
};

export const removeWorktree = async (primary: string, path: string) => {
  const there = await stat(path).then(
    () => true,
    () => false,
  );

  if (there) await removing(['-C', primary, 'worktree', 'remove', '--force', path]);

  await removing(['-C', primary, 'worktree', 'prune']);
};
