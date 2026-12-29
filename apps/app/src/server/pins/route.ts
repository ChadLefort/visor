import { PinPlaceSchema } from '@visor/shared/home/pin-places';
import { PinInputSchema } from '@visor/shared/home/pins';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createPinContext } from './context';
import { pinAt, setPin } from './pins';

export const createPinRoutes = (store: ReturnType<typeof createPinContext>) =>
  new Hono<ApiEnv>()
    .post(
      '/pins',
      jsonBody(PinInputSchema, {
        message: 'Provide a chat, ticket or project and whether it is pinned.',
      }),
      async (c) => c.json(await setPin(store, c.req.valid('json'))),
    )
    .post(
      '/pins/place',
      jsonBody(PinPlaceSchema, { message: 'Provide what to pin and the pin it goes next to.' }),
      async (c) => c.json(await pinAt(store, c.req.valid('json'))),
    );

export type PinsApp = ReturnType<typeof createPinRoutes>;
