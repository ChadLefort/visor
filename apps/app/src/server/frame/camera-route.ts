import {
  FRAME_CAMERA_LIMITS,
  FrameCameraCandidateSchema,
  type FrameCameraChange,
  FrameCameraChangeSchema,
  FrameCameraEntitySchema,
  FrameCameraOfferSchema,
  FrameCameraSessionIdSchema,
  type FrameCameraToday,
} from '@visor/shared/frame-camera';
import { Hono, type MiddlewareHandler } from 'hono';
import * as z from 'zod/mini';

import { jsonBody, paramOf, type PublicEnv } from '@/lib/http/middleware.server';
import { json, ownedEventStream, type StreamHooks } from '@/lib/http/response.server';

import type { FrameCameras } from './camera';

type FrameCameraEnv = PublicEnv & { Variables: { device: string } };

// A session's events are an answer and a few candidates; a frame that leaves more unread is gone.
const STREAM_BACKLOG = 64 * 1024;

const notFound = () => json(404, { error: 'Camera not found.' });
const entityParam = paramOf(z.object({ entity: FrameCameraEntitySchema }), notFound);
const sessionParam = paramOf(z.object({ session: FrameCameraSessionIdSchema }), notFound);

/** A camera's view beside its video: today's rings and motion, and its doorbell's settings. */
export type FrameCameraView = {
  today: (entity: string) => Promise<FrameCameraToday>;
  change: (entity: string, change: FrameCameraChange) => Promise<void>;
};

/**
 * A frame's live camera view, under `/api/frame/camera`: ICE servers, a session started from the
 * frame's offer, the session's events, the frame's candidates, and closing it, with today's rings
 * and motion and the doorbell's settings. Each session belongs to the frame that started it.
 * `hooks` ties an event stream to that frame's pairing.
 */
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
