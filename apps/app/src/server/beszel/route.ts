import { ServerParamSchema, ServersQuerySchema } from '@visor/shared/integrations/beszel';
import { Hono } from 'hono';

import { paramOf, parsedBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { parseBeszelUpdate } from './config';
import type { Beszel } from './service';

/** Connectors' Beszel, and the Servers page's readings. Only numbers leave; never the token. */
export const createBeszelRoutes = (beszel: Beszel) =>
  new Hono<ApiEnv>()
    .get('/beszel', async (c) => c.json(await beszel.settings()))
    .post('/beszel', parsedBody(parseBeszelUpdate), async (c) =>
      c.json(await beszel.save(c.req.valid('json'))),
    )
    .get('/servers', queryOf(ServersQuerySchema), async (c) =>
      c.json(await beszel.overview(c.req.valid('query').range ?? '1h')),
    )
    .get('/servers/:id', paramOf(ServerParamSchema), queryOf(ServersQuerySchema), async (c) =>
      c.json(await beszel.detail(c.req.valid('param').id, c.req.valid('query').range ?? '1h')),
    );

export type BeszelApp = ReturnType<typeof createBeszelRoutes>;
