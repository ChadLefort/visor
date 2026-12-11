import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createPinContext } from './context';
import { parsePinInput, parsePinPlace, pinAt, setPin } from './pins';

export const createPinRoutes = (store: ReturnType<typeof createPinContext>) =>
  new Hono<ApiEnv>()
    .post('/pins', parsedBody(parsePinInput), async (c) =>
      c.json(await setPin(store, c.req.valid('json'))),
    )
    .post('/pins/place', parsedBody(parsePinPlace), async (c) =>
      c.json(await pinAt(store, c.req.valid('json'))),
    );

export type PinsApp = ReturnType<typeof createPinRoutes>;
