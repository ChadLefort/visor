import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';
import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { lockedWorktreeRefusal, worktreeRecord } from '@visor/shared/git/worktree-record.node';
import type { Worktree } from '@visor/shared/projects/repositories';

import { captureGit } from '~/server/processes/git';

const LIST_TIMEOUT = 5000;
const REMOVE_TIMEOUT = 120_000;

// The checkout's own entry comes first; a bare, detached or missing worktree has no branch to offer.
const branchWorktrees = (list: string, ownCheckout: boolean) =>
  parseWorktreeList(list)
    .slice(ownCheckout ? 0 : 1)
    .flatMap(({ path, branch, prunable }) => (branch && !prunable ? [{ path, branch }] : []));

// Git touches a worktree's index and HEAD in its own directory under the repository's .git as it's
// used, so the newer of the two says when that was.
const usedAt = async (path: string) => {
  const directory = await worktreeRecord(path);

  if (!directory) return undefined;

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

type ListOptions = {
  ticketOf?: (branch: string) => Promise<string | undefined>;
  vmFolder?: string;
};

export const listWorktrees = async (
  repository: string,
  { ticketOf, vmFolder }: ListOptions = {},
): Promise<Worktree[]> => {
  const result = await captureGit(['worktree', 'list', '--porcelain'], {
    cwd: repository,
    timeout: LIST_TIMEOUT,
  }).catch(() => /* A repository git can't read has no worktrees to offer. */ undefined);

  if (!result?.ok) return [];

  const worktrees = await Promise.all(
    branchWorktrees(result.stdout, repository === vmFolder).map(async ({ path, branch }) => {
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

const gone = (directory: string) =>
  stat(directory).then(
    () => false,
    (error: unknown) => isMissing(error),
  );

export const uncommittedChanges = async (directory: string) => {
  if (await gone(directory)) return false;

  const { code, stdout } = await captureGit(
    ['-C', directory, 'status', '--porcelain', '--untracked-files=normal'],
    { stderr: 'ignore' },
  );

  // oxlint-disable-next-line visor/comments -- Git that can't say counts as uncommitted work, so nothing there is deleted
  return code !== 0 || stdout.trim().length > 0;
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

  if (there) {
    const refusal = await lockedWorktreeRefusal(path);

    if (refusal) throw new Error(refusal);

    await removing(['-C', primary, 'worktree', 'remove', '--force', path]);
  }

  await removing(['-C', primary, 'worktree', 'prune']);
};
