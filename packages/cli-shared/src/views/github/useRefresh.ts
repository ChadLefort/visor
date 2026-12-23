import { useQueryClient } from '@tanstack/react-query';
import { githubKey } from '@visor/cli-shared/features/github/queries';
import type { Move } from '@visor/cli-shared/navigation/moves';

export const useRefresh = (repo?: string): Move => {
  const queries = useQueryClient();

  return {
    key: 'r',
    label: 'Refresh',
    run: () => void queries.invalidateQueries({ queryKey: githubKey(repo) }),
  };
};
