import {
  BackgroundInputSchema,
  KeepEnvironmentInputSchema,
} from '@visor/shared/background/background';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { Background } from './background';

export const createBackgroundRoutes = (background: Background) =>
  new Hono<ApiEnv>()
    .get('/background', async (c) => c.json(await background.status()))
    .post(
      '/background',
      jsonBody(BackgroundInputSchema, { message: 'Say whether to run in the background.' }),
      async (c) => {
        const status = await background.setEnabled(c.req.valid('json').enabled);

        if (!status) {
          return c.json(
            { error: 'Only the desktop app’s backend can run in the background.' },
            404,
          );
        }

        return c.json(status);
      },
    )
    .post(
      '/background/environment',
      jsonBody(KeepEnvironmentInputSchema, {
        message: 'Say whether to start with the last environment.',
      }),
      async (c) => {
        const status = await background.keepEnvironment(c.req.valid('json').keep);

        if (!status) {
          return c.json({ error: 'Only the Mac app keeps a copy of the environment.' }, 404);
        }

        return c.json(status);
      },
    );

export type BackgroundApp = ReturnType<typeof createBackgroundRoutes>;
