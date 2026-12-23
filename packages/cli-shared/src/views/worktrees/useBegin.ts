import { useApp } from '@visor/cli-shared/app/context';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';

import { usePerform } from './useRuns';

export const useBegin = () => {
  const { managed } = useApp();
  const perform = usePerform();

  return (
    { path, name }: Pick<Worktree, 'path' | 'name'>,
    services: readonly string[],
    next?: () => void,
  ) =>
    perform({
      id: path,
      doing: 'Starting...',
      act: async () => ({
        ...(await managed.start({ workspace: path, services: [...services] })),
        done: `Started ${name}`,
      }),
      next,
    });
};
