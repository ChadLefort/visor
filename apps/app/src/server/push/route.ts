import {
  ApnsActivitySchema,
  ApnsActivityStartSchema,
  ApnsRegisterSchema,
  ApnsToggleSchema,
  ApnsUnregisterSchema,
  PRESENCE_EVERY_MS,
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PUSH_RELAY_PATH,
  PushDeviceRemoveSchema,
  PushDismissedSchema,
  PushPresenceSchema,
} from '@visor/shared/notifications/push';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream, readBody } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { cameOverNetwork } from '~/server/auth/request-policy';
import { linked, UNKNOWN_INSTANCE } from '~/server/link/middleware';
import type { LinkedEnv } from '~/server/link/middleware';
import { parseSubscription, UnsubscribeSchema } from '~/server/push/config';

import type { createPushService } from './service';

// oxlint-disable-next-line visor/comments
// A few notices a minute at most; a page that leaves this much unread is gone.
const NOTICE_BACKLOG = 64 * 1024;

export const createPushRoutes = (
  push: ReturnType<typeof createPushService>,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get('/push', (c) => c.json(push.settings()))
    // oxlint-disable-next-line visor/comments
    // Whether the owner is at a Mac is read on this host, so only the desktop app on it counts.
    .get('/push/notices', (c) =>
      ownedEventStream(c.req.raw, hooks(c), { backlog: NOTICE_BACKLOG }, (events) =>
        push.listen({
          desktop: c.req.query('desktop') === '1' && !cameOverNetwork(c.req.raw.headers),
          show: (notice) => {
            events.send('notice', JSON.stringify(notice));

            return !events.closed();
          },
          withdraw: (ids) => events.send('withdraw', JSON.stringify({ ids })),
        }),
      ),
    )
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
    .post('/push/dismissed', jsonBody(PushDismissedSchema, { limit: 64 * 1024 }), async (c) => {
      await push.dismissed(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .get('/push/dismissed', (c) => c.json({ ids: push.cleared() }))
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
  new Hono<LinkedEnv>()
    .post(PUSH_RELAY_PATH, linked(link), async (c) =>
      (await app.relay(c.var.caller.url, await readBody(c.req.raw)))
        ? c.json({ sent: true })
        : c.json(UNKNOWN_INSTANCE, 401),
    )
    .post(PUSH_DESK_PATH, linked(link), async (c) => c.json(await app.desk()))
    .post(PUSH_CLEARED_PATH, linked(link), async (c) => {
      await app.clearedLinked(c.var.caller.url, await readBody(c.req.raw));

      return c.json({ ok: true } as const);
    })
    .post(PUSH_DESKTOP_PATH, linked(link), async (c) =>
      c.json(await app.showLinked(await readBody(c.req.raw))),
    );
