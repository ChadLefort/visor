import { queryOptions, useQuery } from '@tanstack/react-query';
import { mentionInstances, otherInstances } from '@visor/shared/composer/mentions';
import type { MentionInstance } from '@visor/shared/composer/mentions';
import type { LinkView } from '@visor/shared/link/link';
import { INSTANCE_ANSWERS } from '@visor/shared/workflow/held-start';
import { THIS_INSTANCE, UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import type { InstanceVerdict } from '@visor/shared/workflow/orchestration';
import { call } from '@visor/ui/api';

import { conversations } from '~/web/data/conversations';
import { linkOptions } from '~/web/settings/instances/link-hooks';

export const REPOSITORY_INSTANCES_KEY = ['link', 'repository'] as const;

export const repositoryInstancesOptions = (project: string | undefined) =>
  queryOptions({
    queryKey: [...REPOSITORY_INSTANCES_KEY, project],
    queryFn: ({ signal }) =>
      call(
        conversations.link.repository.$get(
          { query: { project: project ?? '' } },
          { init: { signal } },
        ),
      ),
    enabled: Boolean(project),
    // An instance that answers again, or gets the repository, frees a line it held up. The server
    // keeps each answer 10 seconds.
    ...INSTANCE_ANSWERS,
    retry: false,
  });

export type InstanceChoice = MentionInstance &
  InstanceVerdict & { online: boolean; todo: InstanceVerdict };

export const useInstanceChoices = (project: string | undefined, inVm = false) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const members = link ? mentionInstances(link, inVm) : [];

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

  return { self: link?.linked ? link.self : THIS_INSTANCE, choices };
};

const linkedSelf = (view: LinkView) =>
  view.linked && otherInstances(view).length > 0
    ? view.members.find((member) => member.url === view.self)
    : undefined;

type RunPlace = { url: string; name: string };

export const useRunPlace = (instance: RunPlace | undefined): RunPlace | undefined => {
  const self = useQuery({ ...linkOptions, staleTime: 60_000, select: linkedSelf }).data;

  return instance ?? (self && { url: self.url, name: self.name });
};
