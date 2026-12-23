import { useQuery } from '@tanstack/react-query';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import type { RoutedWorktree } from '@visor/cli-shared/features/worktrees/overview';

export const useBranchPulls = (worktrees: readonly RoutedWorktree[]) => {
  const queries = useGithubQueries();
  const { data: repo, error: lost } = useQuery(queries.here());
  const branches = worktrees.map(({ branch }) => branch);

  const { data = {}, error } = useQuery({
    ...queries.branchPulls(repo ?? '', branches),
    enabled: repo !== undefined && branches.length > 0,
  });

  return { repo, pullOf: ({ branch }: RoutedWorktree) => data[branch], error: lost ?? error };
};

export type BranchPulls = ReturnType<typeof useBranchPulls>;
