import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';

import type { CopilotServer } from './copilot';

export const createCopilotServerRoutes = (copilot: CopilotServer) =>
  new Hono<ApiEnv>()
    .basePath('/copilot-server')
    .get('/', (c) => c.json(copilot.status()))
    .post('/', async (c) => {
      // The status says why a download failed.
      await copilot.install().catch(() => undefined);

      return c.json(copilot.status());
    })
    .delete('/', async (c) => {
      await copilot.remove();

      return c.json(copilot.status());
    });

export type CopilotServerApp = ReturnType<typeof createCopilotServerRoutes>;
