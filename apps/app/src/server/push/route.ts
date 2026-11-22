import {
  ApnsActivitySchema,
  ApnsActivityStartSchema,
  ApnsRegisterSchema,
  ApnsUnregisterSchema,
  PRESENCE_EVERY_MS,
  PUSH_RELAY_PATH,
  PushPresenceSchema,
} from '@visor/shared/push';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { anyBody, type ApiEnv, jsonBody, parsedBody } from '@/lib/http/middleware.server';
import { readBody } from '@/lib/http/response.server';
import { linked, UNKNOWN_INSTANCE } from '@/server/link/middleware';
import { parseApnsKey, parseSubscription, UnsubscribeSchema } from '@/server/push/config';

import type { createPushService } from './service';

export const createPushRoutes = (push: ReturnType<typeof createPushService>) =>
  new Hono<ApiEnv>()
    .get('/push', (c) => c.json(push.settings()))
    .post('/push/subscribe', parsedBody(parseSubscription), async (c) =>
      c.json(await push.subscribe(c.req.valid('json'))),
    )
    .post('/push/unsubscribe', jsonBody(UnsubscribeSchema), async (c) =>
      c.json(await push.unsubscribe(c.req.valid('json'))),
    )
    // The APNs signing key is saved as a secret; only whether there is one comes back.
    .post('/push/apns/key', parsedBody(parseApnsKey), async (c) =>
      c.json(await push.saveApnsKey(c.req.valid('json'))),
    )
    .post('/push/apns/key/remove', anyBody, async (c) => c.json(await push.removeApnsKey()))
    .post('/push/apns/register', jsonBody(ApnsRegisterSchema), async (c) =>
      c.json(await push.registerPhone(c.req.valid('json'))),
    )
    .post('/push/apns/unregister', jsonBody(ApnsUnregisterSchema), async (c) =>
      c.json(await push.unregisterPhone(c.req.valid('json'))),
    )
    .post('/push/apns/activity', jsonBody(ApnsActivitySchema), async (c) => {
      await push.registerActivity(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .post('/push/apns/activity-start', jsonBody(ApnsActivityStartSchema), async (c) => {
      await push.registerActivityStart(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    // What an open page is showing, said often, so it's small and answers only how often to say it.
    .post('/push/presence', jsonBody(PushPresenceSchema, { limit: 1024 }), (c) => {
      push.presence(c.req.valid('json'));

      return c.json({ ok: true, everyMs: PRESENCE_EVERY_MS } as const);
    });

export type PushApp = ReturnType<typeof createPushRoutes>;

export const createPushRelayRoutes = (
  app: ReturnType<typeof createPushService>,
  link: Parameters<typeof linked>[0],
) =>
  new Hono<PublicEnv>().post(PUSH_RELAY_PATH, linked(link), async (c) =>
    (await app.relay(c.req.raw.headers, await readBody(c.req.raw)))
      ? c.json({ sent: true })
      : c.json(UNKNOWN_INSTANCE, 401),
  );
