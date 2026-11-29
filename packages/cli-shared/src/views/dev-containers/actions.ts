import {
  restartContainer,
  startContainer,
} from '@visor/cli-shared/features/dev-containers/dev-containers';
import type {
  DevWorktree,
  Stage,
  Started,
} from '@visor/cli-shared/features/dev-containers/dev-containers';
import type { ManagedClient } from '@visor/cli-shared/managed/client';

import { runCreateBranchStep } from '../worktrees/CreateBranchStep';

export type DevContainerAction =
  | { kind: 'start'; services: string[] }
  | { kind: 'restart'; services: string[] }
  | { kind: 'stop' }
  | { kind: 'remove' };

export type DevContainerRun = {
  repo: string;
  worktree: DevWorktree;
  action: DevContainerAction;
  baseRef: string;
};

export const stagesFor = ({ worktree, action, baseRef }: DevContainerRun): Stage[] => {
  switch (action.kind) {
    case 'start':
      return [
        ...(baseRef ? (['branch'] as const) : []),
        ...(worktree.mode === 'container' ? [] : (['prepare'] as const)),
        'start',
      ];
    case 'restart':
      return ['stop', 'start'];
    case 'stop':
    case 'remove':
      return [action.kind];
  }
};

const ensureBranch = (repo: string, branchName: string, baseRef: string) =>
  new Promise<void>((resolve, reject) => {
    void runCreateBranchStep({
      repo,
      branchName,
      baseRef,
      onCreated: resolve,
      onError: (error) => reject(new Error(error)),
    });
  });

export const performAction = async (
  managed: ManagedClient,
  { repo, worktree, action, baseRef }: DevContainerRun,
  onStage: (stage: Stage) => void,
): Promise<Started | undefined> => {
  switch (action.kind) {
    case 'start':
      if (baseRef) {
        onStage('branch');
        await ensureBranch(repo, worktree.branch, baseRef);
      }

      return startContainer(managed, { repo, worktree, services: action.services }, onStage);
    case 'restart':
      return restartContainer(managed, worktree.path, action.services, onStage);
    case 'stop':
      onStage('stop');
      await managed.stop(worktree.path);

      return undefined;
    case 'remove':
      onStage('remove');
      await managed.remove(worktree.path);

      return undefined;
  }
};
