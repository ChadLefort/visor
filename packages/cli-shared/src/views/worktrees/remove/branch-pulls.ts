import { queryOptions } from '@tanstack/react-query';
import { buildRepo, fetchBranchPulls } from '@visor/cli-shared/features/github/api';
import { resultData } from '@visor/cli-shared/types/result';

// The list reads again only after a minute, so coming back from a removal doesn't call gh again.
const STALE_MS = 60_000;

/**
 * Each branch's newest pull request in the definition's repository, or the checkout's; null outside
 * a GitHub checkout. It says whether a worktree's work has merged before the worktree is removed.
 */
export const branchPullsQuery = (repository: string | undefined, branches: readonly string[]) =>
  queryOptions({
    queryKey: ['worktrees', 'branch-pulls', repository ?? 'checkout', branches],
    queryFn: async () => {
      const repo = await buildRepo(repository);

      return repo.ok ? resultData(await fetchBranchPulls(repo.data, branches)) : null;
    },
    enabled: branches.length > 0,
    staleTime: STALE_MS,
  });
