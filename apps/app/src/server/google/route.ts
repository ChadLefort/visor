import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { parseGoogleUpdate } from '~/server/google/config';

import type { openGoogle } from './runtime';

export const createGoogleRoutes = (google: ReturnType<typeof openGoogle>) =>
  new Hono<ApiEnv>()
    .get('/google', async (c) => c.json(await google.settings()))
    .post('/google', parsedBody(parseGoogleUpdate), async (c) =>
      c.json(await google.save(c.req.valid('json'))),
    );

export type GoogleApp = ReturnType<typeof createGoogleRoutes>;
