import { mentionInstances } from '@visor/shared/composer/mentions';
import { LinkViewSchema } from '@visor/shared/link/link';
import { UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const RunInstancesSchema = z.object({
  instances: z.array(
    z.object({
      url: z.string(),
      run: z.object({ status: z.string(), pickable: z.boolean() }),
    }),
  ),
});

export const useLinked = (wanted: boolean) => {
  const link = useRead({ name: 'link', path: '/api/link', schema: LinkViewSchema, wanted });

  return {
    self: link?.linked ? link.members.find(({ url }) => url === link.self) : undefined,
    others: link ? mentionInstances(link) : [],
  };
};

export const useInstances = (project = '') => {
  const { self, others } = useLinked(true);

  const answers = useRead({
    name: 'run-instances',
    path: `/api/link/repository?${new URLSearchParams({ project })}`,
    schema: RunInstancesSchema,
    wanted: project !== '' && others.length > 0,
  });

  return {
    self,
    others: others.map(({ url, name }) => ({
      url,
      name,
      ...(answers?.instances.find((answer) => answer.url === url)?.run ?? UNASKED_INSTANCE),
    })),
  };
};
