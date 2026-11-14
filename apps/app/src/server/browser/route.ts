import { Hono } from 'hono';

import type { ApiEnv } from '@/lib/http/middleware.server';
import type { createBrowserActions } from '@/server/browser/actions';

/** The dev servers the browser pane offers, and its tabs' icons. */
export const createBrowserRoutes = (
  app: Pick<ReturnType<typeof createBrowserActions>, 'devServers' | 'favicon'>,
) =>
  new Hono<ApiEnv>()
    .get('/dev-servers', async (c) => c.json(await app.devServers(c.req.raw.signal)))
    // Fetched by the backend because the app only loads its own images.
    .get('/browser/favicon', async (c) => {
      const favicon = await app.favicon(c.req.query('url') ?? '', c.req.raw.signal);

      if (!favicon) return new Response(null, { status: 404 });

      return new Response(favicon.bytes, {
        headers: {
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          'Content-Type': favicon.type,
          'Cache-Control': 'private, max-age=86400',
        },
      });
    });

export type BrowserApp = ReturnType<typeof createBrowserRoutes>;
