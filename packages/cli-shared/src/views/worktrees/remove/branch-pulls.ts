import { queryOptions } from '@tanstack/react-query';
import { buildRepo, fetchBranchPulls } from '@visor/cli-shared/features/github/api';
import { resultData } from '@visor/cli-shared/types/result';

// The list reads again only after a minute, so coming back from a removal doesn't call gh again.
const STALE_MS = 60_000;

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
