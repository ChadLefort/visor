import { useQuery } from '@tanstack/react-query';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { getWorktreePaths, listWorktrees } from '@visor/cli-shared/features/worktrees/git';

import { WorktreeRemoveFlow } from './WorktreeRemoveFlow';

type WorktreeRemoveProps = {
  onBack: () => void;
};

const WORKTREES_KEY = ['worktrees'] as const;

export const WorktreeRemove = ({ onBack }: WorktreeRemoveProps) => {
  const { repo, worktreesRoot } = getWorktreePaths(useAppConfig());

  const {
    data: worktrees = [],
    isFetching: loading,
    refetch,
  } = useQuery({
    queryKey: [...WORKTREES_KEY, repo, worktreesRoot],
    queryFn: () => listWorktrees(repo, worktreesRoot),
  });

  return loading ? (
    <PaneLoader label="Loading worktrees..." />
  ) : (
    <WorktreeRemoveFlow
      repo={repo}
      worktrees={worktrees}
      worktreesRoot={worktreesRoot}
      refresh={() => void refetch()}
      onBack={onBack}
    />
  );
};
