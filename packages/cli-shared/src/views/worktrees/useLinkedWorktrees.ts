import { useQuery } from '@tanstack/react-query';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';
import { useWorktreeQueries } from '@visor/cli-shared/features/worktrees/queries';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { ItemLink } from '@visor/cli-shared/page/ItemPane';

export const useLinkedWorktrees = (isLinked: (worktree: Worktree) => boolean): ItemLink[] => {
  const openView = useOpenView();
  const { data = [] } = useQuery(useWorktreeQueries().list());

  return data.filter(isLinked).map(({ name, path }) => ({
    key: 'w',
    label: 'Worktree',
    text: name,
    run: () => openView({ name: 'worktrees', at: path }),
  }));
};
