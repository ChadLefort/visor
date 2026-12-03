import { queryOptions } from '@tanstack/react-query';
import { MentionAgentDefinitionsSchema } from '@visor/shared/composer/mentions';
import { call } from '@visor/ui/api';
import * as z from 'zod/mini';

import { conversation, conversations, keyed } from '~/web/data/conversations';

export const AGENT_DEFINITIONS_KEY = ['agent-definitions'] as const;

export const agentDefinitionsOptions = (key?: string, project?: string) =>
  queryOptions({
    queryKey: [...AGENT_DEFINITIONS_KEY, key ?? null, project ?? null],
    meta: { settings: ['agentsRoot'] },
    queryFn: async ({ signal }) =>
      z.parse(
        MentionAgentDefinitionsSchema,
        await call(
          key
            ? conversation['agent-definitions'].$get(keyed(key), { init: { signal } })
            : conversations['agent-definitions'].$get(
                { query: project ? { project } : {} },
                { init: { signal } },
              ),
        ),
      ),
    staleTime: 60_000,
  });
