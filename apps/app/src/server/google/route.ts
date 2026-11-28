import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '~/lib/http/middleware.server';
import { parseGoogleUpdate } from '~/server/google/config';

import type { openGoogle } from './runtime';

export const createGoogleRoutes = (google: ReturnType<typeof openGoogle>) =>
  new Hono<ApiEnv>()
    .get('/google', async (c) => c.json(await google.settings()))
    .post('/google', parsedBody(parseGoogleUpdate), async (c) =>
      c.json(await google.save(c.req.valid('json'))),
    );

export type GoogleApp = ReturnType<typeof createGoogleRoutes>;
