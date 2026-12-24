import { FRAME_AUTHORITIES_MAX } from '@visor/frame-shared/wire/authorities';
import { FrameCalendarParamsSchema } from '@visor/frame-shared/wire/calendar';
import { FRAME_RING_EVENT } from '@visor/frame-shared/wire/camera';
import { FrameSensorDaysSchema } from '@visor/frame-shared/wire/devices';
import {
  FRAME_API_PATH,
  FRAME_APP_HEADER,
  FRAME_CA_HEADER,
  FRAME_CARD_BYTES,
  FRAME_COOKIE,
  FRAME_PAGE_CARDS_MAX,
  FRAME_PAGES_MAX,
  FRAME_ROUTES,
  FRAME_STREAM,
  FRAME_TABS_MAX,
  FrameBrightnessSchema,
  FrameHomeCallSchema,
  FrameNeedDoSchema,
  FramePairSchema,
  FramePhotoChoiceSchema,
  FrameRenameSchema,
  FrameSettingsUpdateSchema,
  FrameShowingSchema,
  FrameTodoDoneSchema,
} from '@visor/frame-shared/wire/frame';
import {
  FRAME_BUILD_HEADER,
  FRAME_SIGNER_HEADER,
  FRAME_UPDATE_EVENT,
  FrameUpdateReportSchema,
  FrameUpdateSendSchema,
} from '@visor/frame-shared/wire/update';
import { SSE_PING_MS } from '@visor/shared/streams/transport';
import { TODO_ID } from '@visor/shared/todos/todo-list';
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { generateCookie, getCookie } from 'hono/cookie';
import { defineMiddleware } from 'hono/handler';
import * as z from 'zod/mini';

import {
  inFlightLimit,
  jsonBody,
  noQuery,
  paramOf,
  signedInAfter,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv, PublicEnv } from '~/lib/http/middleware.server';
import { json, NAMED_PING, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import { createFrameCameraRoutes } from './camera-route';
import type { Frame } from './service';
import { isFrameChatKey } from './today';

type FrameEnv = PublicEnv & { Variables: { device: string } };

export type FrameOwnerSession = (request: Request) => Promise<string | undefined>;

const OWNER = 'owner:';

export type FrameStreamHooks = (
  request: Request,
  authorized: () => Promise<boolean>,
) => StreamHooks;

// Chrome keeps a cookie at most 400 days; each stream renews it, so a frame on the wall keeps it.
const COOKIE_SECONDS = 400 * 24 * 60 * 60;
const STREAM_BACKLOG = 1024 * 1024;
const MAX_IN_FLIGHT = 32;
const MAX_PAIRING = 8;

const SETTINGS_BYTES =
  FRAME_TABS_MAX * FRAME_PAGES_MAX * FRAME_PAGE_CARDS_MAX * FRAME_CARD_BYTES + 65_536;

// oxlint-disable-next-line visor/comments -- SSE comments never reach the page's EventSource
/**
 * A comment keeps the connection open each heartbeat without waking the page; a named ping, as
 * often as the frame expects one, lets it tell a dead link from a quiet one.
 */
const FRAME_PING = {
  text: NAMED_PING.text,
  every: Math.round(FRAME_STREAM.pingMs / SSE_PING_MS),
};

const PHOTO_ID = /^[A-Za-z0-9-]{1,64}$/;
const VACUUM_ID = /^vacuum\.[a-z0-9_]{1,200}$/;
const SENSOR_ID = /^sensor\.[a-z0-9_]{1,200}$/;
const SPEAKER_ID = /^media_player\.[a-z0-9_]{1,200}$/;

const unpaired = () =>
  json(401, { error: 'Sign in to Visor, or pair this frame again from Settings, Frame.' });

const notFound = () => json(404, { error: 'Frame endpoint not found.' });

const frameCookie = (token: string) =>
  generateCookie(FRAME_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    path: FRAME_API_PATH,
    maxAge: COOKIE_SECONDS,
  });

type Streams = Map<string, Set<() => void>>;

const appVersion = (header: string | undefined) =>
  header && /^[0-9A-Za-z.+-]{1,20}$/.test(header) ? header : undefined;

const SHA256 = /^[0-9a-f]{64}$/;

const authoritiesReport = (header: string | undefined) => {
  const authorities = header?.split(',');

  return authorities &&
    authorities.length <= FRAME_AUTHORITIES_MAX &&
    authorities.every((item) => SHA256.test(item))
    ? { authorities }
    : {};
};

const appReport = (c: Context<FrameEnv>) => {
  const app = appVersion(c.req.header(FRAME_APP_HEADER));
  const build = c.req.header(FRAME_BUILD_HEADER);
  const signer = c.req.header(FRAME_SIGNER_HEADER);

  return {
    ...(app ? { app } : {}),
    ...(build && /^[1-9]\d{0,9}$/.test(build) && Number(build) <= 2_100_000_000
      ? { build: Number(build) }
      : {}),
    ...(signer && SHA256.test(signer) ? { signer } : {}),
    ...authoritiesReport(c.req.header(FRAME_CA_HEADER)),
  };
};

const frameStream =
  (frame: Frame, hooks: FrameStreamHooks, streams: Streams, active: Active) =>
  (c: Context<FrameEnv>) => {
    const device = c.get('device');
    const owner = device.startsWith(OWNER);
    const token = owner ? undefined : getCookie(c, FRAME_COOKIE);
    const authorized = () => active(c.req.raw, device);

    if (!owner) void frame.pairings.seen(device).catch(() => {});

    const app = owner ? undefined : appReport(c);

    const response = ownedEventStream(
      c.req.raw,
      hooks(c.req.raw, authorized),
      { backlog: STREAM_BACKLOG, namedPing: FRAME_PING },
      (events) => {
        const open = streams.get(device) ?? new Set();

        streams.set(device, open.add(events.close));

        const unsubscribe = frame.hub.subscribe((section, data) => events.send(section, data));

        // Rings aren't a section: a frame hears only those after it connected, never a replay.
        const stopRings = frame.rings((ring) =>
          events.send(FRAME_RING_EVENT, JSON.stringify(ring)),
        );

        const offline = owner ? undefined : frame.presence.open(device, app);

        // An update is for one frame: only its own streams hear it, and never the owner's browser.
        const stopUpdates = owner
          ? undefined
          : frame.appUpdates.updates.listen(device, (push) =>
              events.send(FRAME_UPDATE_EVENT, JSON.stringify(push)),
            );

        if (app?.build !== undefined) frame.appUpdates.updates.built(device, app.build);

        return () => {
          unsubscribe();
          stopRings();
          stopUpdates?.();
          offline?.();
          open.delete(events.close);

          if (!open.size) streams.delete(device);
        };
      },
    );

    if (token) response.headers.append('Set-Cookie', frameCookie(token));

    return response;
  };

type Active = (request: Request, device: string) => Promise<boolean>;

const pairedOnly = (frame: Frame, ownerSession: FrameOwnerSession) =>
  defineMiddleware<FrameEnv>(async (c, next) => {
    const device = await frame.pairings.authorize(getCookie(c, FRAME_COOKIE));

    const session = device ? undefined : await ownerSession(c.req.raw).catch(() => undefined);

    if (!device && !session) return unpaired();

    c.set('device', device ?? `${OWNER}${session}`);
    await next();
  });

const inFlight = (max: number) =>
  inFlightLimit<FrameEnv>(max, () => json(429, { error: 'Visor is busy. Try again shortly.' }));

const createFramePairRoute = (frame: Frame) =>
  new Hono<FrameEnv>().post(
    FRAME_ROUTES.pair,
    inFlight(MAX_PAIRING),
    jsonBody(FramePairSchema, { limit: 1024 }),
    async (c) => {
      const { code, ...as } = c.req.valid('json');
      const paired = await frame.pairings.redeem(code, as);

      return c.json({ id: paired.id, name: paired.name }, 200, {
        'Set-Cookie': frameCookie(paired.token),
      });
    },
  );

/**
 * The frame's own API at `/api/frame`, for a paired frame's cookie or the signed-in owner's
 * browser. Pairing trades a setup code for the cookie. Neither reaches anything outside these
 * routes: the cookie's path is `/api/frame`, and the owner's session only opens what it already
 * could.
 */
export const createFrameClientRoutes = (
  frame: Frame,
  hooks: FrameStreamHooks,
  ownerSession: FrameOwnerSession,
) => {
  const streams: Streams = new Map();

  const active: Active = async (request, device) =>
    device.startsWith(OWNER)
      ? (await ownerSession(request).catch(() => undefined)) === device.slice(OWNER.length)
      : frame.pairings.active(device);

  frame.pairings.onRevoke((device) => {
    for (const close of streams.get(device) ?? []) close();
  });

  const paired = pairedOnly(frame, ownerSession);
  const stream = frameStream(frame, hooks, streams, active);

  return (
    new Hono<FrameEnv>()
      .basePath(FRAME_API_PATH)
      .use('*', noQuery('Frame requests take no URL parameters.'))
      // Anyone may pair, so it comes before the limit the paired frames share and has its own.
      .route('/', createFramePairRoute(frame))
      .use('*', inFlight(MAX_IN_FLIGHT))
      .get(FRAME_ROUTES.authorities, async (c) => c.json(await frame.authorities()))
      .get('/stream', paired, stream)
      .get('/calendar/:view/:day', paired, paramOf(FrameCalendarParamsSchema), async (c) => {
        const { view, day } = c.req.valid('param');

        return c.json(await frame.calendar(view, day));
      })
      .post(
        '/todos/:id',
        paired,
        paramOf(z.object({ id: z.string().check(z.regex(TODO_ID)) }), notFound),
        jsonBody(FrameTodoDoneSchema, { limit: 256 }),
        async (c) => {
          await frame.todo(c.req.valid('param').id, c.req.valid('json').done);

          return c.json({ ok: true as const });
        },
      )
      .post('/brightness', paired, jsonBody(FrameBrightnessSchema, { limit: 256 }), async (c) => {
        await frame.brightness(c.req.valid('json'));

        return c.json({ ok: true as const });
      })
      .route('/photo-source', createFramePhotoSourceRoutes(frame, paired))
      .post('/showing', paired, jsonBody(FrameShowingSchema, { limit: 256 }), (c) => {
        const device = c.get('device');

        if (!device.startsWith(OWNER)) frame.presence.show(device, c.req.valid('json').screen);

        return c.json({ ok: true as const });
      })
      .post(
        '/needs/:id',
        paired,
        paramOf(z.object({ id: z.string().check(z.minLength(1), z.maxLength(200)) }), notFound),
        jsonBody(FrameNeedDoSchema, { limit: 512 }),
        async (c) => {
          await frame.need(c.req.valid('param').id, c.req.valid('json').action);

          return c.json({ ok: true as const });
        },
      )
      .route('/update', createFrameUpdateRoutes(frame, paired))
      .route('/chats', createFrameChatRoutes(frame, paired))
      .route('/home', createFrameHomeRoutes(frame, paired))
      .get(
        '/photos/:id',
        paired,
        paramOf(z.object({ id: z.string().check(z.regex(PHOTO_ID)) }), notFound),
        async (c) =>
          frame.photo(c.req.valid('param').id, c.req.raw.signal, c.req.header('if-none-match')),
      )
      .route(
        '/camera',
        createFrameCameraRoutes(
          frame.cameras,
          { today: frame.cameraToday, change: frame.changeCamera },
          paired,
          (request, device) => hooks(request, () => active(request, device)),
        ),
      )
      .all('*', notFound)
  );
};

const frameOnly = defineMiddleware<FrameEnv>(async (c, next) => {
  if (c.get('device').startsWith(OWNER)) {
    return json(403, { error: 'Only a paired frame downloads the frame app.' });
  }

  await next();
});

const createFrameUpdateRoutes = (frame: Frame, paired: MiddlewareHandler<FrameEnv>) =>
  new Hono<FrameEnv>()
    .use('*', paired, frameOnly)
    .get('/apk', () => frame.appUpdates.apk())
    .post('/', jsonBody(FrameUpdateReportSchema, { limit: 512 }), (c) => {
      frame.appUpdates.report(c.get('device'), c.req.valid('json'));

      return c.json({ ok: true as const });
    });

const createFramePhotoSourceRoutes = (frame: Frame, paired: MiddlewareHandler<FrameEnv>) =>
  new Hono<FrameEnv>()
    .use('*', paired)
    .get('/', async (c) => c.json(await frame.photoChoices(c.req.raw.signal)))
    .post('/', jsonBody(FramePhotoChoiceSchema, { limit: 512 }), async (c) => {
      await frame.choosePhotos(c.req.valid('json'));

      return c.json({ ok: true as const });
    });

const chatKey = paramOf(z.object({ key: z.string().check(z.refine(isFrameChatKey)) }), notFound);

const createFrameChatRoutes = (frame: Frame, paired: MiddlewareHandler<FrameEnv>) =>
  new Hono<FrameEnv>()
    .use('*', paired)
    .get('/:key', chatKey, async (c) => c.json(await frame.chat(c.req.valid('param').key)))
    .post('/:key/listen', chatKey, async (c) =>
      c.json(await frame.listen(c.req.valid('param').key)),
    )
    .post('/:key/stop', chatKey, async (c) => {
      await frame.unlisten(c.req.valid('param').key);

      return c.json({ ok: true as const });
    });

const createFrameHomeRoutes = (frame: Frame, paired: MiddlewareHandler<FrameEnv>) =>
  new Hono<FrameEnv>()
    .use('*', paired)
    .post('/call', jsonBody(FrameHomeCallSchema, { limit: 2048 }), async (c) =>
      c.json(await frame.call(c.req.valid('json'))),
    )
    .get(
      '/vacuum-map/:id',
      paramOf(z.object({ id: z.string().check(z.regex(VACUUM_ID)) }), notFound),
      async (c) => c.json(await frame.vacuumMap(c.req.valid('param').id, c.req.raw.signal)),
    )
    .get(
      '/history/:id/:days',
      paramOf(
        z.object({
          id: z.string().check(z.regex(SENSOR_ID)),
          days: FrameSensorDaysSchema,
        }),
        notFound,
      ),
      async (c) => {
        const { id, days } = c.req.valid('param');

        return c.json(await frame.sensorRange(id, days));
      },
    )
    .get(
      '/media-queue/:id',
      paramOf(z.object({ id: z.string().check(z.regex(SPEAKER_ID)) }), notFound),
      async (c) => c.json(await frame.mediaQueue(c.req.valid('param').id)),
    )
    .get(
      '/media-art/:id/:version',
      paramOf(
        z.object({
          id: z.string().check(z.regex(SPEAKER_ID)),
          version: z.string().check(z.regex(/^[a-z0-9]{1,40}$/)),
        }),
        notFound,
      ),
      async (c) => {
        const { id, version } = c.req.valid('param');
        const art = await frame.mediaArt(id, version, c.req.raw.signal);

        // Only a picture goes to the page, whatever Home Assistant labelled it.
        if (!art.type.startsWith('image/')) return notFound();

        return new Response(art.bytes, {
          headers: {
            'content-type': art.type,
            // Its URL names its version, so it never changes.
            'cache-control': 'private, max-age=86400, immutable',
            'x-content-type-options': 'nosniff',
          },
        });
      },
    )
    .get(
      '/vacuum-upkeep/:id',
      paramOf(z.object({ id: z.string().check(z.regex(VACUUM_ID)) }), notFound),
      async (c) => c.json(await frame.vacuumUpkeep(c.req.valid('param').id)),
    );

const signedOut = 'Sign in before managing the frame.';

export const createFrameOwnerRoutes = (frame: Frame) =>
  new Hono<ApiEnv>()
    .basePath('/frame-settings')
    .use('*', noQuery('Frame settings take no URL parameters.'))
    .get('/', async (c) => c.json(await frame.owner.view()))
    .post(
      '/',
      jsonBody(FrameSettingsUpdateSchema, { limit: SETTINGS_BYTES }),
      stillSignedIn(signedOut),
      async (c) => c.json(await frame.owner.save(c.req.valid('json'))),
    )
    .post('/setup', stillSignedIn(signedOut), signedInAfter(signedOut), async (c) =>
      c.json(await frame.owner.setup()),
    )
    .post(
      '/devices/:id',
      paramOf(z.object({ id: z.uuid() })),
      jsonBody(FrameRenameSchema, { limit: 512 }),
      stillSignedIn(signedOut),
      async (c) =>
        c.json(await frame.owner.rename(c.req.valid('param').id, c.req.valid('json').name)),
    )
    .delete(
      '/devices/:id',
      paramOf(z.object({ id: z.uuid() })),
      stillSignedIn(signedOut),
      async (c) => {
        await frame.owner.revoke(c.req.valid('param').id);

        return c.json({ ok: true as const });
      },
    )
    .post('/app', async (c) =>
      c.json(await frame.owner.uploadApp(c.req.raw.body, c.req.raw.signal, c.var.authorized)),
    )
    .post(
      '/devices/:id/update',
      paramOf(z.object({ id: z.uuid() })),
      jsonBody(FrameUpdateSendSchema, { limit: 256 }),
      stillSignedIn(signedOut),
      async (c) =>
        c.json(
          await frame.owner.sendUpdate(
            c.req.valid('param').id,
            c.req.valid('json').reinstall ?? false,
          ),
        ),
    )
    .get('/entities', async (c) => c.json(await frame.owner.entities(c.req.raw.signal)))
    .get('/albums', async (c) => c.json({ albums: await frame.owner.albums(c.req.raw.signal) }));

export type FrameOwnerApp = ReturnType<typeof createFrameOwnerRoutes>;
