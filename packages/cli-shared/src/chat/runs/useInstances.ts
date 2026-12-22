import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { LinkViewSchema } from '@visor/shared/link/link';
import { INSTANCE_ANSWERS } from '@visor/shared/workflow/held-start';
import { UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import type { ChatBackend } from '../backend/client';
import { answerQuery, useRead } from '../backend/useRead';

const VerdictSchema = z.object({ status: z.string(), pickable: z.boolean() });

const RunInstancesSchema = z.object({
  instances: z.array(
    z.object({
      url: z.string(),
      online: z._default(z.boolean(), true),
      run: VerdictSchema,
      todo: z._default(VerdictSchema, UNASKED_INSTANCE),
      start: z.optional(z.object({ state: z.enum(['blocked', 'clones']), text: z.string() })),
    }),
  ),
});

export const instanceAnswers = (chats: ChatBackend, project: string) => ({
  ...answerQuery(chats, {
    path: withQuery(API_PATHS.linkRepository, { project }),
    schema: RunInstancesSchema,
  }),
  ...INSTANCE_ANSWERS,
  enabled: project !== '',
  retry: false,
});

export const useLinked = (wanted: boolean) => {
  const link = useRead({ path: API_PATHS.link, schema: LinkViewSchema, wanted });

  const others = link ? mentionInstances(link) : [];

  return {
    self: link?.linked ? link.members.find(({ url }) => url === link.self) : undefined,
    others,
    nameOf: (url: string) =>
      others.find((other) => other.url === url)?.name ?? URL.parse(url)?.host ?? url,
    todoSync: link?.linked === true && link.sync.todos,
  };
};

export const useInstances = (project = '') => {
  const { chats } = useApp();
  const { others, ...linked } = useLinked(true);
  const asked = instanceAnswers(chats, project);
  const { data: answers } = useQuery({ ...asked, enabled: asked.enabled && others.length > 0 });

  return {
    ...linked,
    others: others.map(({ url, name }) => {
      const answer = answers?.instances.find((item) => item.url === url);

      return {
        url,
        name,
        online: answer?.online ?? true,
        todo: answer?.todo ?? UNASKED_INSTANCE,
        ...(answer?.run ?? UNASKED_INSTANCE),
      };
    }),
  };
};
