import { HeartbeatInputSchema } from '@visor/shared/crons/heartbeat';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createHeartbeatService } from './service';

export const createHeartbeatRoutes = (heartbeat: ReturnType<typeof createHeartbeatService>) =>
  new Hono<ApiEnv>()
    .get('/heartbeat', async (c) => c.json(await heartbeat.view()))
    .post(
      '/heartbeat',
      jsonBody(HeartbeatInputSchema, {
        message:
          'Provide the heartbeat settings: whether it’s on, a channel, its hours, how often it checks, what it watches and your notes.',
      }),
      async (c) => c.json(await heartbeat.save(c.req.valid('json'))),
    )
    .post('/heartbeat/check', async (c) => c.json(await heartbeat.check()));

export type HeartbeatApp = ReturnType<typeof createHeartbeatRoutes>;
