import {
  ApnsActivitySchema,
  ApnsRegisterSchema,
  ApnsToggleSchema,
  ApnsUnregisterSchema,
  NOTICE_EVENTS,
  PRESENCE_EVERY_MS,
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PUSH_RELAY_PATH,
  PUSH_ROUTES,
  PushDeviceRemoveSchema,
  PushDismissedSchema,
  PushPageSchema,
  PushPresenceSchema,
} from '@visor/shared/notifications/push';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody, parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { NAMED_PING, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { cameOverNetwork } from '~/server/auth/request-policy';
import { linked, signedJson, UNKNOWN_INSTANCE } from '~/server/link/middleware';
import type { LinkedEnv } from '~/server/link/middleware';
import { parseSubscription, UnsubscribeSchema } from '~/server/push/config';

import { parsePushCleared, parseRelayedNotice, parseShownNotice } from './service';
import type { createPushService } from './service';

const NOTICE_BACKLOG = 64 * 1024;

export const createPushRoutes = (
  push: ReturnType<typeof createPushService>,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
) =>
  new Hono<ApiEnv>()
    .get(PUSH_ROUTES.settings, (c) => c.json(push.settings()))
    .get(PUSH_ROUTES.notices, (c) =>
      ownedEventStream(
        c.req.raw,
        hooks(c),
        { backlog: NOTICE_BACKLOG, namedPing: NAMED_PING },
        (events) =>
          push.listen({
            desktop: c.req.query('desktop') === '1' && !cameOverNetwork(c.req.raw.headers),
            terminal: PushPageSchema.safeParse(c.req.query('terminal')).data,
            show: (notice) => {
              events.send(NOTICE_EVENTS.notice, JSON.stringify(notice));

              return !events.closed();
            },
            withdraw: (ids) => events.send(NOTICE_EVENTS.withdraw, JSON.stringify({ ids })),
          }),
      ),
    )
    .post(PUSH_ROUTES.subscribe, parsedBody(parseSubscription), async (c) =>
      c.json(await push.subscribe(c.req.valid('json'))),
    )
    .post(PUSH_ROUTES.unsubscribe, jsonBody(UnsubscribeSchema), async (c) =>
      c.json(await push.unsubscribe(c.req.valid('json'))),
    )
    .post(PUSH_ROUTES.removeDevice, jsonBody(PushDeviceRemoveSchema), async (c) =>
      c.json(await push.removeDevice(c.req.valid('json').id)),
    )
    .post(PUSH_ROUTES.apnsEnabled, jsonBody(ApnsToggleSchema), async (c) =>
      c.json(await push.setApnsEnabled(c.req.valid('json').enabled)),
    )
    .post(PUSH_ROUTES.register, jsonBody(ApnsRegisterSchema), async (c) =>
      c.json(await push.registerPhone(c.req.valid('json'))),
    )
    .post(PUSH_ROUTES.unregister, jsonBody(ApnsUnregisterSchema), async (c) => {
      await push.unregisterPhone(c.req.valid('json').token);

      return c.json({ ok: true } as const);
    })
    .post(PUSH_ROUTES.activity, jsonBody(ApnsActivitySchema), async (c) => {
      await push.registerActivity(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .post(PUSH_ROUTES.activityStart, jsonBody(ApnsActivitySchema), async (c) => {
      await push.registerActivityStart(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .post(PUSH_ROUTES.dismissed, jsonBody(PushDismissedSchema, { limit: 64 * 1024 }), async (c) => {
      await push.dismissed(c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .get(PUSH_ROUTES.dismissed, (c) => c.json({ ids: push.cleared() }))
    // What an open page is showing, said often, so it's small and answers only how often to say it.
    .post(PUSH_ROUTES.presence, jsonBody(PushPresenceSchema, { limit: 1024 }), (c) => {
      push.presence(c.req.valid('json'));

      return c.json({ ok: true, everyMs: PRESENCE_EVERY_MS } as const);
    });

export type PushApp = ReturnType<typeof createPushRoutes>;

export const createPushRelayRoutes = (
  app: ReturnType<typeof createPushService>,
  link: Parameters<typeof linked>[0],
) =>
  new Hono<LinkedEnv>()
    .post(PUSH_RELAY_PATH, signedJson(link, parseRelayedNotice), async (c) =>
      (await app.relay(c.var.caller.url, c.req.valid('json')))
        ? c.json({ sent: true })
        : c.json(UNKNOWN_INSTANCE, 401),
    )
    .post(PUSH_DESK_PATH, linked(link), async (c) => c.json(await app.desk()))
    .post(PUSH_CLEARED_PATH, signedJson(link, parsePushCleared), async (c) => {
      await app.clearedLinked(c.var.caller.url, c.req.valid('json'));

      return c.json({ ok: true } as const);
    })
    .post(PUSH_DESKTOP_PATH, signedJson(link, parseShownNotice), async (c) =>
      c.json(await app.showLinked(c.req.valid('json'))),
    );
