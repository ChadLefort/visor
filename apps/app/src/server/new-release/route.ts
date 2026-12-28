import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';

import type { GroupUpdate } from './group-update';

export const createUpdateRoutes = (updates: GroupUpdate) =>
  new Hono<ApiEnv>()
    .get('/updates', async (c) => c.json(await updates.view()))
    .post('/updates', async (c) => {
      updates.start();

      return c.json(await updates.view());
    });

export type UpdateApp = ReturnType<typeof createUpdateRoutes>;
