import { GoogleUpdateSchema } from '@visor/shared/integrations/google';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { GOOGLE_UPDATE_ERROR } from '~/server/google/config';

import type { createGoogleService } from './service';

export const createGoogleRoutes = (google: ReturnType<typeof createGoogleService>) =>
  new Hono<ApiEnv>()
    .get('/google', async (c) => c.json(await google.settings()))
    .post('/google', jsonBody(GoogleUpdateSchema, { message: GOOGLE_UPDATE_ERROR }), async (c) =>
      c.json(await google.save(c.req.valid('json'))),
    );

export type GoogleApp = ReturnType<typeof createGoogleRoutes>;
