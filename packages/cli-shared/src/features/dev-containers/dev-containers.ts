import { basename, dirname, join } from 'node:path';

import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { DEVCONTAINER_CONFIGS } from '@visor/cli-shared/managed/containers/devcontainer';
import { exists } from '@visor/cli-shared/managed/files';
import { describeWorkspace } from '@visor/cli-shared/managed/workspaces/services';
import type { Worktree } from '@visor/cli-shared/types/common';
import { errorMessage } from '@visor/cli-shared/utils/error-message';
import { JIRA_KEY_PREFIX } from '@visor/shared/jira-panel';
import type { ManagedResult } from '@visor/shared/managed-protocol';
import { workspaceHost } from '@visor/shared/managed-workspace';

import { listWorktrees } from '../worktrees/git';

/** A worktree's runtime, fixed when it's first prepared: a container, the host, or not set up yet. */
export type WorktreeMode = 'container' | 'host' | 'new';

export type DevWorktree = Worktree & {
  mode: WorktreeMode;
  /** A container worktree's service status, when it could be read. */
  status?: ManagedResult<'status'>;
  error?: string;
};

export type Stage = 'branch' | 'prepare' | 'start' | 'stop' | 'remove';

export const listDevWorktrees = async (
  managed: ManagedClient,
  repo: string,
  worktreesRoot: string,
) =>
  Promise.all(
    (await listWorktrees(repo, worktreesRoot)).map(async (worktree): Promise<DevWorktree> => {
      // A worktree whose folder is gone has nothing set up, which shouldn't hide the others.
      const { mode } = await describeWorkspace(worktree.path).catch(() => ({
        mode: 'new' as const,
      }));

      if (mode !== 'container') return { ...worktree, mode };

      return managed.status(worktree.path).then(
        (status) => ({ ...worktree, mode, status }),
        (error: unknown) => ({ ...worktree, mode, error: errorMessage(error) }),
      );
    }),
  );

export const hasDevcontainerConfig = async (path: string) => {
  for (const config of DEVCONTAINER_CONFIGS) if (await exists(join(path, config))) return true;

  return false;
};

export type Started = { status: ManagedResult<'status'>; notes: string[] };

const started = (result: ManagedResult<'start'>): Started => ({
  status: { running: true, services: result.services, container: result.container, phone: [] },
  notes: result.notes ?? [],
});

type StartTarget = { repo: string; worktree: DevWorktree; services: string[] };

export const startContainer = async (
  managed: ManagedClient,
  { repo, worktree, services }: StartTarget,
  onStage: (stage: Stage) => void,
) => {
  let workspace = worktree.path;

  if (worktree.mode !== 'container') {
    onStage('prepare');
    workspace = (
      await managed.prepare({
        sourceRepo: repo,
        root: dirname(worktree.path),
        name: basename(worktree.path),
        branch: worktree.branch,
        mode: 'container',
        // Visor names a ticket's worktree by its key, which its branch starts with.
        host:
          JIRA_KEY_PREFIX.exec(worktree.branch)?.[0].toLowerCase() ??
          workspaceHost(undefined, worktree.branch),
      })
    ).workspace;
  }

  onStage('start');

  return started(await managed.start({ workspace, services, mode: 'container' }));
};

/** Containers have no managed restart, so this stops the stack and starts the same services again. */
export const restartContainer = async (
  managed: ManagedClient,
  workspace: string,
  services: string[],
  onStage: (stage: Stage) => void,
) => {
  onStage('stop');
  await managed.stop(workspace);
  onStage('start');

  return started(await managed.start({ workspace, services, mode: 'container' }));
};

export const runningServices = (status: ManagedResult<'status'> | undefined) => [
  ...new Set(status?.services.map((endpoint) => endpoint.service)),
];
