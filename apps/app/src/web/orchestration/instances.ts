import { queryOptions, useQuery } from '@tanstack/react-query';
import type { LinkView } from '@visor/shared/link';
import { type MentionInstance, mentionInstances } from '@visor/shared/mentions';
import { type RunInstances, RunInstancesSchema } from '@visor/shared/orchestration';
import { request } from '@visor/ui/api';

import { linkOptions } from '@/web/settings/instances/link-hooks';

type RepositoryInstance = RunInstances['instances'][number];

/** Every link answer about a project's repository, which a Start the server refused reads again. */
export const REPOSITORY_INSTANCES_KEY = ['link', 'repository'] as const;

export const repositoryInstancesOptions = (project: string | undefined) =>
  queryOptions({
    queryKey: [...REPOSITORY_INSTANCES_KEY, project],
    queryFn: ({ signal }) =>
      request(
        `/api/link/repository?project=${encodeURIComponent(project ?? '')}`,
        RunInstancesSchema,
        { signal },
      ),
    enabled: Boolean(project),
    staleTime: 30_000,
    // An instance that answers again, or gets the repository, frees a line it held up. The server
    // keeps each answer 10 seconds.
    refetchInterval: 15_000,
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

const membersOf = (view: LinkView) => (view.linked ? view.members : []);

/** A linked instance as Settings shows it, this one included, for its badge, by its address. */
export const useLinkMember = (url: string) =>
  useQuery({ ...linkOptions, staleTime: 60_000, select: membersOf }).data?.find(
    (member) => member.url === url,
  );

// This instance as its link lists it, while it's linked to at least one other.
const linkedSelf = (view: LinkView) =>
  view.linked && mentionInstances(view).length > 0
    ? view.members.find((member) => member.url === view.self)
    : undefined;

type RunPlace = { url: string; name: string };

/**
 * Where a split's run works, for its mark: its instance, or this one once this one is linked to
 * another, so every run says where it is. A single instance names none.
 */
export const useRunPlace = (instance: RunPlace | undefined): RunPlace | undefined => {
  const self = useQuery({ ...linkOptions, staleTime: 60_000, select: linkedSelf }).data;

  return instance ?? (self && { url: self.url, name: self.name });
};
