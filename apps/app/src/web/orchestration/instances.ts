import { queryOptions, useQuery } from '@tanstack/react-query';
import { type MentionInstance, mentionInstances } from '@visor/shared/mentions';
import { request } from '@visor/ui/api';
import * as z from 'zod/mini';

import { linkOptions } from '@/web/settings/instances/link-hooks';

// What the owner's other instances say about a project's repository, as the link route answers.
const RepositoryInstancesSchema = z.object({
  instances: z.array(
    z.object({
      url: z.string(),
      name: z.string(),
      online: z.boolean(),
      repository: z.enum(['has', 'missing', 'unknown']),
      canClone: z.boolean(),
    }),
  ),
});

export type RepositoryInstance = z.infer<typeof RepositoryInstancesSchema>['instances'][number];

const repositoryInstancesOptions = (project: string | undefined) =>
  queryOptions({
    queryKey: ['link', 'repository', project],
    queryFn: ({ signal }) =>
      request(
        `/api/link/repository?project=${encodeURIComponent(project ?? '')}`,
        RepositoryInstancesSchema,
        { signal },
      ),
    enabled: Boolean(project),
    staleTime: 30_000,
    // A folder that isn't one of the owner's projects is refused; every instance reads "Can't tell".
    retry: false,
  });

/** An instance as a picker offers it: its badge, whether it can take the work and why not. */
export type InstanceChoice = MentionInstance & { status: string; pickable: boolean };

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
export const useInstanceChoices = (project: string | undefined) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link ? mentionInstances(link) : [];

  const answers = useQuery({
    ...repositoryInstancesOptions(project),
    enabled: members.length > 0 && Boolean(project),
  }).data;

  const choices: InstanceChoice[] = members.map((member) => ({
    ...member,
    ...instanceStatus(answers?.instances.find((item) => item.url === member.url)),
  }));

  return { self: link?.linked ? link.self : undefined, choices };
};

/** A linked instance as Settings shows it, for its badge, by its address. */
export const useLinkMember = (url: string) =>
  useQuery({ ...linkOptions, staleTime: 60_000, select: mentionInstances }).data?.find(
    (member) => member.url === url,
  );
