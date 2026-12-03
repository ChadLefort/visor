import { queryOptions } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { LinkedPlanningSchema } from '@visor/shared/todos/planning';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { PlanningApp } from '~/server/planning/route';

const api = hc<PlanningApp>('/api').planning;

export const planningKey = (conversation?: string) =>
  conversation === undefined ? (['planning'] as const) : (['planning', conversation] as const);

export const planningOptions = (conversation: string) =>
  queryOptions({
    queryKey: planningKey(conversation),
    queryFn: async ({ signal }) =>
      LinkedPlanningSchema.parse(
        await call(api[':key'].$get({ param: { key: conversation } }, { init: { signal } })),
      ),
    retry: false,
  });

export const invalidatePlanning = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: planningKey() });
