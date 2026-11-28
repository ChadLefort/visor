import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '~/lib/http/middleware.server';

import type { createPinContext } from './context';
import { parsePinInput, setPin } from './pins';

export const createPinRoutes = (store: ReturnType<typeof createPinContext>) =>
  new Hono<ApiEnv>().post('/pins', parsedBody(parsePinInput), async (c) =>
    c.json(await setPin(store, c.req.valid('json'))),
  );

export type PinsApp = ReturnType<typeof createPinRoutes>;
