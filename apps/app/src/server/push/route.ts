import {
  ApnsActivitySchema,
  ApnsActivityStartSchema,
  ApnsRegisterSchema,
  ApnsToggleSchema,
  ApnsUnregisterSchema,
  PRESENCE_EVERY_MS,
  PUSH_DESK_PATH,
  PUSH_RELAY_PATH,
  PushDeviceRemoveSchema,
  PushPresenceSchema,
} from '@visor/shared/push';
import { Hono } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { readBody } from '~/lib/http/response.server';
import { cameOverNetwork } from '~/server/auth/request-policy';
import { linked, UNKNOWN_INSTANCE } from '~/server/link/middleware';
import type { LinkedEnv } from '~/server/link/middleware';
import { parseSubscription, UnsubscribeSchema } from '~/server/push/config';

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
    .post('/push/devices/remove', jsonBody(PushDeviceRemoveSchema), async (c) =>
      c.json(await push.removeDevice(c.req.valid('json').id)),
    )
    .post('/push/apns/enabled', jsonBody(ApnsToggleSchema), async (c) =>
      c.json(await push.setApnsEnabled(c.req.valid('json').enabled)),
    )
    .post('/push/apns/register', jsonBody(ApnsRegisterSchema), async (c) =>
      c.json(await push.registerPhone(c.req.valid('json'))),
    )
    .post('/push/apns/unregister', jsonBody(ApnsUnregisterSchema), async (c) => {
      await push.unregisterPhone(c.req.valid('json').token);

      return c.json({ ok: true } as const);
    })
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
      const { notifies, ...report } = c.req.valid('json');

      // oxlint-disable-next-line visor/comments
      // Whether the owner is at the Mac is read on this host, so only a page on it can tell them.
      push.presence(
        notifies && !cameOverNetwork(c.req.raw.headers) ? { ...report, notifies } : report,
      );

      return c.json({ ok: true, everyMs: PRESENCE_EVERY_MS } as const);
    });

export type PushApp = ReturnType<typeof createPushRoutes>;

export const createPushRelayRoutes = (
  app: ReturnType<typeof createPushService>,
  link: Parameters<typeof linked>[0],
) =>
  new Hono<LinkedEnv>()
    .post(PUSH_RELAY_PATH, linked(link), async (c) =>
      (await app.relay(c.var.caller.url, await readBody(c.req.raw)))
        ? c.json({ sent: true })
        : c.json(UNKNOWN_INSTANCE, 401),
    )
    .post(PUSH_DESK_PATH, linked(link), async (c) => c.json(await app.desk()));
