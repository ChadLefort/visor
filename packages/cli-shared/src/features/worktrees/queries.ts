import { queryOptions } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { runningWorkspaces, serviceLog } from '@visor/cli-shared/managed/workspaces/services';
import { defaultBranch } from '@visor/cli-shared/managed/workspaces/worktree';

import { getWorktreePaths, listRefs, listWorktrees, uncommittedFiles } from './git';
import { loadWorktrees } from './overview';

export const WORKTREES_KEY = ['worktrees'] as const;

const RUNNING_FRESH_MS = 10_000;

export const useWorktreeQueries = () => {
  const { config, managed } = useApp();
  const { repo, worktreesRoot } = getWorktreePaths(config);

  return {
    all: () =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'all', repo],
        queryFn: () => loadWorktrees(managed, repo, worktreesRoot),
      }),
    list: () =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'list', repo],
        queryFn: () => listWorktrees(repo, worktreesRoot),
      }),
    running: () =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'running', repo],
        queryFn: async () => {
          const linked = await listWorktrees(repo, worktreesRoot);
          const own = new Set([repo, ...linked.map(({ path }) => path)]);

          return (await runningWorkspaces()).filter(({ workspace }) => own.has(workspace));
        },
        staleTime: RUNNING_FRESH_MS,
      }),
    uncommitted: (path: string) =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'uncommitted', path],
        queryFn: () => uncommittedFiles(path),
      }),
    log: (path: string, service: string) =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'log', path, service],
        queryFn: () => serviceLog(path, service),
      }),
    branches: () =>
      queryOptions({
        queryKey: [...WORKTREES_KEY, 'branches', repo],
        queryFn: async () => {
          const [base, local, origin] = await Promise.all([
            defaultBranch(repo),
            listRefs(repo, 'local'),
            listRefs(repo, 'origin'),
          ]);

          return { base, local, origin };
        },
      }),
  };
};
