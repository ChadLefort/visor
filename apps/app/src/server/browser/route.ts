import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { createBrowserActions } from '~/server/browser/actions';
import { remoteImageResponse } from '~/server/images/remote-image';

export const createBrowserRoutes = (
  app: Pick<ReturnType<typeof createBrowserActions>, 'favicon' | 'suggestions'>,
) =>
  new Hono<ApiEnv>()
    .get('/browser/favicon', async (c) =>
      remoteImageResponse(await app.favicon(c.req.query('url') ?? '', c.req.raw.signal)),
    )
    .get('/browser/suggestions', async (c) =>
      c.json(await app.suggestions(c.req.query('q') ?? '', c.req.raw.signal)),
    );

export type BrowserApp = ReturnType<typeof createBrowserRoutes>;
