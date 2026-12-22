import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { runningWorkspaces } from '@visor/cli-shared/managed/workspaces/services';
import type { ManagedEndpoint, ManagedPhone } from '@visor/shared/cli/managed-services';

type RunningWorktree = {
  workspace: string;
  services: ManagedEndpoint[];
  phone?: ManagedPhone[];
  container?: { project: string };
};

const runningContainers = async (managed: ManagedClient, own: ReadonlySet<string>) =>
  (
    await Promise.all(
      (await managed.docker.workspaces())
        .filter((workspace) => own.has(workspace))
        .map((workspace) =>
          managed.status(workspace).then(
            (status) => (status.running ? [{ workspace, ...status }] : []),
            () => [],
          ),
        ),
    )
  ).flat();

export const loadRunning = async (
  managed: ManagedClient,
  own: ReadonlySet<string>,
): Promise<RunningWorktree[]> => {
  const [workspaces, containers] = await Promise.all([
    runningWorkspaces(),
    runningContainers(managed, own),
  ]);

  return [...workspaces.filter(({ workspace }) => own.has(workspace)), ...containers];
};
