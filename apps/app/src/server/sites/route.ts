import { SITE_REQUEST_HEADER } from '@visor/shared/sites';
import { Hono } from 'hono';

import type { ApiEnv } from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';
import { fetchImage, remoteImageResponse } from '@/server/images/remote-image';

import { proxySite } from './proxy';
import type { Sites } from './sites';

const proxy = (sites: Sites) => async (request: Request, id: string) => {
  if (!request.headers.has(SITE_REQUEST_HEADER))
    return json(403, { error: 'Open sites in the Visor app.' });

  const server = await sites.server(id, request.signal);

  if (!server) return json(404, { error: "That site isn't running." });

  const path = new URL(request.url).pathname.replace(/^.*?\/sites\/[^/]+\/proxy/, '') || '/';

  return proxySite(request, new URL(server.url).origin, path);
};

/** The owner's sites, their icons, and each site's pages through Visor for the iPhone app. */
export const createSiteRoutes = (sites: Sites) => {
  const forward = proxy(sites);

  return new Hono<ApiEnv>()
    .get('/sites', async (c) => c.json({ sites: await sites.list(c.req.raw.signal) }))
    .get('/sites/:id/icon', async (c) => {
      const icon = (await sites.server(c.req.param('id'), c.req.raw.signal))?.icon;

      return remoteImageResponse(icon ? await fetchImage(icon, c.req.raw.signal) : undefined);
    })
    .all('/sites/:id/proxy', (c) => forward(c.req.raw, c.req.param('id')))
    .all('/sites/:id/proxy/*', (c) => forward(c.req.raw, c.req.param('id')));
};

export type SitesApp = ReturnType<typeof createSiteRoutes>;
