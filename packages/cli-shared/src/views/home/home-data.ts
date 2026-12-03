import { noop, queryOptions } from '@tanstack/react-query';
import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { buildRepo } from '@visor/cli-shared/features/github/api';
import { fetchNeedsYouPulls } from '@visor/cli-shared/features/github/pulls';
import type { ManagedClient } from '@visor/cli-shared/managed/client';
import { runningWorkspaces } from '@visor/cli-shared/managed/workspaces/services';
import { queryClient } from '@visor/cli-shared/query-client';
import { resultData } from '@visor/cli-shared/types/result';
import type { ManagedEndpoint, ManagedPhone } from '@visor/shared/cli/managed-services';

// Home reads again only after a minute, so moving along the rail doesn't call gh and Jira each time.
const STALE_MS = 60_000;

export const pullsQuery = (repository?: string) =>
  queryOptions({
    queryKey: ['home', 'pulls', repository ?? 'checkout'],
    queryFn: async () => {
      const repo = await buildRepo(repository);

      return repo.ok ? resultData(await fetchNeedsYouPulls(repo.data)) : null;
    },
    staleTime: STALE_MS,
  });

export const jiraQuery = (load: NonNullable<AppDefinition['jira']>['issues']) =>
  queryOptions({
    queryKey: ['home', 'jira'],
    queryFn: async () => resultData(await load()),
    staleTime: STALE_MS,
  });

export type RunningWorktree = {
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

export const worktreesQuery = (managed: ManagedClient) =>
  queryOptions({
    queryKey: ['home', 'worktrees'],
    queryFn: async (): Promise<RunningWorktree[]> => {
      const [host, containers] = await Promise.all([
        runningWorkspaces(),
        runningContainers(managed),
      ]);

      return [...host, ...containers];
    },
    staleTime: 10_000,
  });

export const prefetchHome = (definition: AppDefinition, managed: ManagedClient) => {
  void queryClient.query(pullsQuery(definition.githubRepo)).catch(noop);
  void queryClient.query(worktreesQuery(managed)).catch(noop);

  if (definition.jira) void queryClient.query(jiraQuery(definition.jira.issues)).catch(noop);
};
