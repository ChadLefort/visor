import { Hono } from 'hono';

import type { ApiEnv } from '@/lib/http/middleware.server';
import { fetchImage, remoteImageResponse } from '@/server/images/remote-image';

import type { Sites } from './sites';

/** The owner's sites and their icons. */
export const createSiteRoutes = (sites: Sites) =>
  new Hono<ApiEnv>()
    .get('/sites', async (c) => c.json({ sites: await sites.list(c.req.raw.signal) }))
    .get('/sites/:id/icon', async (c) => {
      const icon = (await sites.server(c.req.param('id'), c.req.raw.signal))?.icon;

      return remoteImageResponse(icon ? await fetchImage(icon, c.req.raw.signal) : undefined);
    });

export type SitesApp = ReturnType<typeof createSiteRoutes>;
