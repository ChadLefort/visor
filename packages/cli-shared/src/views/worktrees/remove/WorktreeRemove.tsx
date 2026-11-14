import { useQuery } from '@tanstack/react-query';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { getWorktreePaths, listWorktrees } from '@visor/cli-shared/features/worktrees/git';

import { WorktreeRemoveFlow } from './WorktreeRemoveFlow';

type WorktreeRemoveProps = {
  onBack: () => void;
};

export const WorktreeRemove = ({ onBack }: WorktreeRemoveProps) => {
  const { repo, worktreesRoot } = getWorktreePaths(useAppConfig());

  const {
    data: worktrees = [],
    isFetching: loading,
    refetch,
  } = useQuery({
    queryKey: ['worktrees', repo, worktreesRoot],
    queryFn: () => listWorktrees(repo, worktreesRoot),
  });

  return loading ? (
    <Spinner label="Loading worktrees..." />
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
