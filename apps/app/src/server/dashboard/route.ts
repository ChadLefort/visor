import { Hono } from 'hono';

import { type ApiEnv } from '@/lib/http/middleware.server';
import { localImage } from '@/lib/http/response.server';
import type { Events } from '@/server/dashboard/events';
import type { Application } from '@/server/runtime/application.ts';

/** The dashboard and its stream, and the pictures replies show by their path on this Mac. */
export const createDashboardRoutes = (dashboard: Application['dashboard'], events: Events) =>
  new Hono<ApiEnv>()
    .get('/dashboard', async (c) => c.json(await dashboard()))
    .get('/events', (c) =>
      events.dashboard(c.req.raw, {
        desktop: c.req.query('desktop') === '1',
        paneHost: c.req.query('paneHost'),
      }),
    )
    .get('/local-image', (c) => localImage(c.req.query('path') ?? ''));

export type DashboardApp = ReturnType<typeof createDashboardRoutes>;
