import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { parseImmichUpdate } from './config';
import type { Immich } from './service';

export const createImmichRoutes = (immich: Immich) =>
  new Hono<ApiEnv>()
    .get('/immich', async (c) => c.json(await immich.settings()))
    .post('/immich', parsedBody(parseImmichUpdate), async (c) =>
      c.json(await immich.save(c.req.valid('json'))),
    );

export type ImmichApp = ReturnType<typeof createImmichRoutes>;
