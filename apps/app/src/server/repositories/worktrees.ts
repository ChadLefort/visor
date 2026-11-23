import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import type { Worktree } from '@visor/shared/repositories';

import { captureGit } from '@/server/processes/git';

const LIST_TIMEOUT = 5000;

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

// Git touches a worktree's index and HEAD in its own folder under the repository's .git as it's
// used, so the newer of the two says when that was.
const usedAt = async (path: string) => {
  const link = await readFile(join(path, '.git'), 'utf8').catch(() => '');
  const gitdir = /^gitdir: (.+)$/m.exec(link)?.[1]?.trim();

  if (!gitdir) return undefined;

  const folder = isAbsolute(gitdir) ? gitdir : resolve(path, gitdir);

  const times = await Promise.all(
    ['index', 'HEAD'].map((file) =>
      stat(join(folder, file)).then(
        ({ mtimeMs }) => mtimeMs,
        () => 0,
      ),
    ),
  );

  const newest = Math.max(...times);

  return newest ? new Date(newest).toISOString() : undefined;
};

/**
 * A repository's worktrees besides its own checkout, most recently used first, each with the ticket
 * its branch names when `ticketOf` is given.
 */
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

/** Every worktree of the owner's projects, which a folder chat may work in. */
export const projectWorktrees = async (projects: readonly string[]) => {
  const lists = await Promise.all(projects.map((path) => listWorktrees(path)));

  return lists.flat().map(({ path }) => path);
};
