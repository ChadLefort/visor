import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { mentionInstances } from '@visor/shared/composer/mentions';
import { LinkViewSchema } from '@visor/shared/link/link';
import { UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const VerdictSchema = z.object({ status: z.string(), pickable: z.boolean() });

const RunInstancesSchema = z.object({
  instances: z.array(
    z.object({
      url: z.string(),
      online: z._default(z.boolean(), true),
      run: VerdictSchema,
      todo: z._default(VerdictSchema, UNASKED_INSTANCE),
    }),
  ),
});

export const useLinked = (wanted: boolean) => {
  const link = useRead({ path: API_PATHS.link, schema: LinkViewSchema, wanted });

  return {
    self: link?.linked ? link.members.find(({ url }) => url === link.self) : undefined,
    others: link ? mentionInstances(link) : [],
    todoSync: link?.linked === true && link.sync.todos,
  };
};

export const useInstances = (project = '') => {
  const { others, ...linked } = useLinked(true);

  const answers = useRead({
    path: withQuery(API_PATHS.linkRepository, { project }),
    schema: RunInstancesSchema,
    wanted: project !== '' && others.length > 0,
  });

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
