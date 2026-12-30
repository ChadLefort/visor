import { LOCAL_IMAGE_ROUTE } from '@visor/shared/images/local-images';
import { DashboardEventsQuerySchema } from '@visor/shared/streams/transport';
import { Hono } from 'hono';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { Events } from '~/server/dashboard/events';
import type { Application } from '~/server/runtime/application.ts';

export const createDashboardRoutes = (
  { dashboard, localImage }: Pick<Application, 'dashboard' | 'localImage'>,
  events: Events,
) =>
  new Hono<ApiEnv>()
    .get('/dashboard', async (c) => c.json(await dashboard()))
    .get('/events', queryOf(DashboardEventsQuerySchema), (c) =>
      events.dashboard(c.req.raw, c.req.valid('query').desktop !== undefined),
    )
    .get(LOCAL_IMAGE_ROUTE, (c) => localImage(c.req.query('path') ?? ''));

export type DashboardApp = ReturnType<typeof createDashboardRoutes>;
