import { ImmichUpdateSchema } from '@visor/shared/integrations/immich';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { Immich } from './service';

export const createImmichRoutes = (immich: Immich) =>
  new Hono<ApiEnv>()
    .get('/immich', async (c) => c.json(await immich.settings()))
    .post(
      '/immich',
      jsonBody(ImmichUpdateSchema, {
        message: 'Provide the Immich address and an API key from your Immich account settings.',
      }),
      async (c) => c.json(await immich.save(c.req.valid('json'))),
    );

export type ImmichApp = ReturnType<typeof createImmichRoutes>;
