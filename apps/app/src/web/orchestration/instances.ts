import { queryOptions, useQuery } from '@tanstack/react-query';
import { mentionInstances } from '@visor/shared/composer/mentions';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import type { LinkView } from '@visor/shared/link/link';
import { RunInstancesSchema, UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import type { InstanceVerdict } from '@visor/shared/workflow/orchestration';
import { request } from '@visor/ui/api';

import { linkOptions } from '~/web/settings/instances/link-hooks';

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
    // oxlint-disable-next-line visor/comments
    // A directory that isn't one of the owner's projects is refused; every instance reads "Can't tell".
    retry: false,
  });

export type InstanceChoice = MentionInstance &
  InstanceVerdict & { online: boolean; todo: InstanceVerdict };

export const useInstanceChoices = (project: string | undefined) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link ? mentionInstances(link) : [];

  const answers = useQuery({
    ...repositoryInstancesOptions(project),
    enabled: members.length > 0 && Boolean(project),
  }).data;

  const choices = members.map((member): InstanceChoice => {
    const answer = answers?.instances.find((item) => item.url === member.url);

    return {
      ...member,
      ...(answer?.run ?? UNASKED_INSTANCE),
      online: answer?.online ?? true,
      todo: answer?.todo ?? UNASKED_INSTANCE,
    };
  });

  return { self: link?.linked ? link.self : undefined, choices };
};

const linkedSelf = (view: LinkView) =>
  view.linked && mentionInstances(view).length > 0
    ? view.members.find((member) => member.url === view.self)
    : undefined;

type RunPlace = { url: string; name: string };

export const useRunPlace = (instance: RunPlace | undefined): RunPlace | undefined => {
  const self = useQuery({ ...linkOptions, staleTime: 60_000, select: linkedSelf }).data;

  return instance ?? (self && { url: self.url, name: self.name });
};
