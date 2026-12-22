import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { runningWorkspaces } from '@visor/cli-shared/managed/workspaces/services';
import type { ManagedEndpoint, ManagedPhone } from '@visor/shared/cli/managed-services';

type RunningWorktree = {
  workspace: string;
  services: ManagedEndpoint[];
  phone?: ManagedPhone[];
  container?: { project: string };
};

const runningContainers = async (managed: ManagedClient) =>
  (
    await Promise.all(
      (await managed.docker.workspaces()).map((workspace) =>
        managed.status(workspace).then(
          (status) => (status.running ? [{ workspace, ...status }] : []),
          () => [],
        ),
      ),
    )
  ).flat();

export const loadRunning = async (managed: ManagedClient): Promise<RunningWorktree[]> =>
  (await Promise.all([runningWorkspaces(), runningContainers(managed)])).flat();
