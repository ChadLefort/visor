import { HOMEPAGE_STATUS_PATH } from '@visor/shared/integrations/homepage';
import { Hono } from 'hono';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { type ApiEnv } from '~/lib/http/middleware.server';

import type { createHomepageService } from './service';

export const createHomepageRoutes = (homepage: ReturnType<typeof createHomepageService>) =>
  new Hono<ApiEnv>()
    .get('/homepage', async (c) => c.json(await homepage.settings()))
    .post('/homepage/key', async (c) => c.json(await homepage.createKey()))
    .post('/homepage/key/remove', async (c) => c.json(await homepage.removeKey()));

export type HomepageApp = ReturnType<typeof createHomepageRoutes>;

export const createHomepageStatusRoutes = (app: ReturnType<typeof createHomepageService>) =>
  new Hono<PublicEnv>().get(HOMEPAGE_STATUS_PATH, async (c) => {
    const status = await app.status(c.req.header('authorization') ?? null);

    return status ? c.json(status) : c.json({ error: 'Unknown Homepage key.' }, 401);
  });
