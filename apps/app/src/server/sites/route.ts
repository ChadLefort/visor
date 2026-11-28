import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { fetchPageIcon, remoteImageResponse } from '~/server/images/remote-image';

import type { Sites } from './sites';

export const createSiteRoutes = (sites: Sites) =>
  new Hono<ApiEnv>()
    .get('/sites', async (c) => c.json(await sites.list(c.req.raw.signal)))
    .get('/sites/:id/icon', async (c) => {
      const server = await sites.server(c.req.param('id'), c.req.raw.signal);

      return remoteImageResponse(
        server?.icon ? await fetchPageIcon(server.icon, server.url, c.req.raw.signal) : undefined,
      );
    });

export type SitesApp = ReturnType<typeof createSiteRoutes>;
