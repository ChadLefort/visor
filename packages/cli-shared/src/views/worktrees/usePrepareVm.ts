import { basename, dirname } from 'node:path';

import { useApp } from '@visor/cli-shared/app/context';
import { getWorktreePaths } from '@visor/cli-shared/features/worktrees/git';
import type { Worktree } from '@visor/cli-shared/features/worktrees/git';

import { usePerform } from './useRuns';

export const usePrepareVm = () => {
  const { config, managed } = useApp();
  const { repo } = getWorktreePaths(config);
  const perform = usePerform();

  return ({ path, branch }: Pick<Worktree, 'path' | 'branch'>, next?: () => void) => {
    const name = basename(path);

    perform({
      id: path,
      doing: 'Preparing its VM...',
      again: true,
      act: async (onStep) => {
        onStep('making');

        await managed.prepare(
          { mode: 'vm', sourceRepo: repo, root: dirname(path), name, branch },
          onStep,
        );

        return { done: `${name} is ready in its VM` };
      },
      next,
    });
  };
};
