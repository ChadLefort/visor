import {
  DEFAULT_USAGE_RANGE,
  UsageHistoryQuerySchema,
  UsageProviderParamSchema,
} from '@visor/shared/models/usage-history';
import { Hono } from 'hono';

import { paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createUsageHistory } from './service';

export const createUsageHistoryRoutes = (history: ReturnType<typeof createUsageHistory>) =>
  new Hono<ApiEnv>()
    .get('/usage/history', queryOf(UsageHistoryQuerySchema), async (c) =>
      c.json(await history.overview(c.req.valid('query').range ?? DEFAULT_USAGE_RANGE)),
    )
    .get(
      '/usage/history/:provider',
      paramOf(UsageProviderParamSchema),
      queryOf(UsageHistoryQuerySchema),
      async (c) =>
        c.json(
          await history.provider(
            c.req.valid('param').provider,
            c.req.valid('query').range ?? DEFAULT_USAGE_RANGE,
          ),
        ),
    );

export type UsageHistoryApp = ReturnType<typeof createUsageHistoryRoutes>;
