import { queryOptions, useQuery } from '@tanstack/react-query';
import { type MentionInstance, mentionInstances } from '@visor/shared/mentions';
import { type RunInstances, RunInstancesSchema } from '@visor/shared/orchestration';
import { request } from '@visor/ui/api';

import { linkOptions } from '@/web/settings/instances/link-hooks';

type RepositoryInstance = RunInstances['instances'][number];

const repositoryInstancesOptions = (project: string | undefined) =>
  queryOptions({
    queryKey: ['link', 'repository', project],
    queryFn: ({ signal }) =>
      request(
        `/api/link/repository?project=${encodeURIComponent(project ?? '')}`,
        RunInstancesSchema,
        { signal },
      ),
    enabled: Boolean(project),
    staleTime: 30_000,
    // A folder that isn't one of the owner's projects is refused; every instance reads "Can't tell".
    retry: false,
  });

/** An instance as a picker offers it: its badge, whether it can take the work and why not. */
export type InstanceTarget = MentionInstance & { status: string; pickable: boolean };

/** What an instance can do with a project's work, in words, and whether it can take it. */
export const instanceStatus = (
  instance?: Pick<RepositoryInstance, 'online' | 'repository' | 'canClone'>,
) => {
  if (instance && !instance.online) return { status: "Doesn't answer", pickable: false };

  // Unknown, or not asked yet, it may well take the work, and says so if it can't.
  if (!instance || instance.repository === 'unknown')
    return { status: "Can't tell", pickable: true };

  if (instance.repository === 'has') return { status: 'Has the repository', pickable: true };

  return instance.canClone
    ? { status: 'Will clone it', pickable: true }
    : { status: "Doesn't have the repository", pickable: false };
};

/**
 * This instance's address and the owner's other linked instances, each with what it can do with
 * `project`'s work. None while this instance isn't linked.
 */
export const useInstanceTargets = (project: string | undefined) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link ? mentionInstances(link) : [];

  const answers = useQuery({
    ...repositoryInstancesOptions(project),
    enabled: members.length > 0 && Boolean(project),
  }).data;

  const choices: InstanceTarget[] = members.map((member) => ({
    ...member,
    ...instanceStatus(answers?.instances.find((item) => item.url === member.url)),
  }));

  return { self: link?.linked ? link.self : undefined, choices };
};
