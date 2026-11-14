import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '@/lib/http/middleware.server';

import type { createMemoryActions } from './actions';
import { parseMemoryChange } from './files';

export const createMemoryRoutes = (memory: ReturnType<typeof createMemoryActions>) =>
  new Hono<ApiEnv>()
    .get('/memory', async (c) => c.json(await memory.read()))
    .post('/memory', parsedBody(parseMemoryChange), async (c) =>
      c.json(await memory.save(c.req.valid('json'))),
    );

export type MemoryApp = ReturnType<typeof createMemoryRoutes>;
