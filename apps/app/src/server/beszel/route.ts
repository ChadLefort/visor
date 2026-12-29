import {
  BeszelUpdateSchema,
  ServerContainerIdParamSchema,
  ServerContainerRefParamSchema,
  ServerParamSchema,
  ServersQuerySchema,
} from '@visor/shared/integrations/beszel';
import { Hono } from 'hono';

import { jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { Beszel } from './service';

export const createBeszelRoutes = (beszel: Beszel) =>
  new Hono<ApiEnv>()
    .get('/beszel', async (c) => c.json(await beszel.settings()))
    .post(
      '/beszel',
      jsonBody(BeszelUpdateSchema, {
        message: "Provide Beszel's address and an API token for a Beszel user.",
      }),
      async (c) => c.json(await beszel.save(c.req.valid('json'))),
    )
    .get('/servers', queryOf(ServersQuerySchema), async (c) =>
      c.json(await beszel.overview(c.req.valid('query').range ?? '1h')),
    )
    .get('/servers/containers', async (c) => c.json(await beszel.containers()))
    .get('/servers/:id', paramOf(ServerParamSchema), queryOf(ServersQuerySchema), async (c) =>
      c.json(await beszel.detail(c.req.valid('param').id, c.req.valid('query').range ?? '1h')),
    )
    .get(
      '/servers/:id/containers/:containerId',
      paramOf(ServerContainerRefParamSchema),
      queryOf(ServersQuerySchema),
      async (c) => {
        const { id, containerId } = c.req.valid('param');

        return c.json(
          await beszel.containerDetail(id, containerId, c.req.valid('query').range ?? '1h'),
        );
      },
    )
    .get(
      '/servers/:id/containers/:containerId/logs',
      paramOf(ServerContainerIdParamSchema),
      async (c) => {
        const { id, containerId } = c.req.valid('param');

        return c.json(await beszel.containerLogs(id, containerId));
      },
    )
    .get(
      '/servers/:id/containers/:containerId/info',
      paramOf(ServerContainerIdParamSchema),
      async (c) => {
        const { id, containerId } = c.req.valid('param');

        return c.json(await beszel.containerInfo(id, containerId));
      },
    );

export type BeszelApp = ReturnType<typeof createBeszelRoutes>;
