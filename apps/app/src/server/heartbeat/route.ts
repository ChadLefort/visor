import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { parseHeartbeatInput } from '~/server/heartbeat/documents';

import type { createHeartbeatService } from './service';

export const createHeartbeatRoutes = (heartbeat: ReturnType<typeof createHeartbeatService>) =>
  new Hono<ApiEnv>()
    .get('/heartbeat', async (c) => c.json(await heartbeat.view()))
    .post('/heartbeat', parsedBody(parseHeartbeatInput), async (c) =>
      c.json(await heartbeat.save(c.req.valid('json'))),
    )
    .post('/heartbeat/check', async (c) => c.json(await heartbeat.check()));

export type HeartbeatApp = ReturnType<typeof createHeartbeatRoutes>;
