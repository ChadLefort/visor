import { DashboardEventsQuerySchema } from '@visor/shared/transport';
import { Hono } from 'hono';

import { type ApiEnv, queryOf } from '~/lib/http/middleware.server';
import type { Events } from '~/server/dashboard/events';
import type { Application } from '~/server/runtime/application.ts';

/** The dashboard and its stream, and the pictures replies show by their path on this Mac. */
export const createDashboardRoutes = (
  { dashboard, localImage }: Pick<Application, 'dashboard' | 'localImage'>,
  events: Events,
) =>
  new Hono<ApiEnv>()
    .get('/dashboard', async (c) => c.json(await dashboard()))
    .get('/events', queryOf(DashboardEventsQuerySchema), (c) =>
      events.dashboard(c.req.raw, c.req.valid('query')),
    )
    .get('/local-image', (c) => localImage(c.req.query('path') ?? ''));

export type DashboardApp = ReturnType<typeof createDashboardRoutes>;
