import {
  FRAME_CAMERA_LIMITS,
  FrameCameraCandidateSchema,
  FrameCameraChangeSchema,
  FrameCameraEntitySchema,
  FrameCameraOfferSchema,
  FrameCameraSessionIdSchema,
} from '@visor/shared/frame/frame-camera';
import type { FrameCameraChange, FrameCameraToday } from '@visor/shared/frame/frame-camera';
import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import * as z from 'zod/mini';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { PublicEnv } from '~/lib/http/middleware.server';
import { json, ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { FrameCameras } from './camera';

type FrameCameraEnv = PublicEnv & { Variables: { device: string } };

// A session's events are an answer and a few candidates; a frame that leaves more unread is gone.
const STREAM_BACKLOG = 64 * 1024;

const notFound = () => json(404, { error: 'Camera not found.' });
const entityParam = paramOf(z.object({ entity: FrameCameraEntitySchema }), notFound);
const sessionParam = paramOf(z.object({ session: FrameCameraSessionIdSchema }), notFound);

export type FrameCameraView = {
  today: (entity: string) => Promise<FrameCameraToday>;
  change: (entity: string, change: FrameCameraChange) => Promise<void>;
};

export const createFrameCameraRoutes = (
  cameras: FrameCameras,
  view: FrameCameraView,
  paired: MiddlewareHandler<FrameCameraEnv>,
  hooks: (request: Request, device: string) => StreamHooks,
) =>
  new Hono<FrameCameraEnv>()
    .use('*', paired)
    .get('/:entity/today', entityParam, async (c) =>
      c.json(await view.today(c.req.valid('param').entity)),
    )
    .post(
      '/:entity/settings',
      entityParam,
      jsonBody(FrameCameraChangeSchema, { limit: 256 }),
      async (c) => {
        await view.change(c.req.valid('param').entity, c.req.valid('json'));

        return c.json({ ok: true as const });
      },
    )
    .get('/:entity/config', entityParam, async (c) =>
      c.json(await cameras.config(c.req.valid('param').entity)),
    )
    .post(
      '/:entity/sessions',
      entityParam,
      jsonBody(FrameCameraOfferSchema, { limit: FRAME_CAMERA_LIMITS.sdp + 1024 }),
      async (c) => {
        const { entity } = c.req.valid('param');
        const { offer } = c.req.valid('json');

        return c.json({ session: await cameras.start(c.get('device'), entity, offer) });
      },
    )
    .get('/sessions/:session/events', sessionParam, (c) => {
      const device = c.get('device');
      const session = cameras.session(device, c.req.valid('param').session);

      return ownedEventStream(
        c.req.raw,
        hooks(c.req.raw, device),
        { backlog: STREAM_BACKLOG },
        (events) =>
          session.follow({
            send: ({ event, data }) => events.send(event, JSON.stringify(data)),
            end: events.close,
          }),
      );
    })
    .post(
      '/sessions/:session/candidates',
      sessionParam,
      jsonBody(FrameCameraCandidateSchema, { limit: FRAME_CAMERA_LIMITS.candidate + 1024 }),
      async (c) => {
        await cameras.candidate(c.get('device'), c.req.valid('param').session, c.req.valid('json'));

        return c.json({ ok: true as const });
      },
    )
    .delete('/sessions/:session', sessionParam, (c) => {
      cameras.close(c.get('device'), c.req.valid('param').session);

      return c.json({ ok: true as const });
    });
