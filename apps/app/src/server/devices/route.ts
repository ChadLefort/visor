import {
  DeviceIdSchema,
  DeviceInputBatchSchema,
  VideoFormatSchema,
} from '@visor/shared/devices/devices';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod/mini';

import { anyBody, jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { Devices } from './service';

const DeviceParam = z.object({ id: DeviceIdSchema });
const VideoQuery = z.object({ format: VideoFormatSchema });

/**
 * The screen lasts as long as the session that opened it, and holds its request open until it
 * ends, so a page going away still cancels it.
 */
const ownerStream = (body: ReadableStream<Uint8Array>, request: Request, hooks: StreamHooks) => {
  const reader = body.getReader();
  let owned: ReturnType<typeof ownStream> | undefined;

  return new ReadableStream<Uint8Array>({
    start(controller) {
      owned = ownStream(request, hooks, () => {
        void reader.cancel().catch(() => {
          // The hub's stream may have failed already.
        });

        try {
          controller.close();
        } catch {
          // Already closed if the page is the one that went away.
        }
      });
    },
    async pull(controller) {
      const chunk = await reader.read().catch(() => ({ done: true as const }));

      if (chunk.done) owned?.close();
      else if (!owned?.closed()) controller.enqueue(chunk.value);
    },
    cancel: () => owned?.close(),
  });
};

/**
 * The device panel's routes. The browser never reaches the hub itself: Visor asks it for the screen
 * and sends it typed input, so the hub's other routes, like its shell, stay out of reach.
 */
export const createDeviceRoutes = (devices: Devices, hooks: (c: Context<ApiEnv>) => StreamHooks) =>
  new Hono<ApiEnv>()
    .get('/devices', async (c) => c.json(await devices.list()))
    .post('/devices/:id/boot', paramOf(DeviceParam), anyBody, async (c) =>
      c.json(await devices.boot(c.req.valid('param').id)),
    )
    .post('/devices/:id/shutdown', paramOf(DeviceParam), anyBody, async (c) => {
      const { id } = c.req.valid('param');

      await devices.shutdown(id);

      return c.json({ id });
    })
    .post(
      '/devices/:id/input',
      paramOf(DeviceParam),
      jsonBody(DeviceInputBatchSchema, { limit: 16_384 }),
      async (c) => {
        await devices.input(c.req.valid('param').id, c.req.valid('json').events);

        return c.json({ ok: true });
      },
    )
    .get('/devices/:id/video', paramOf(DeviceParam), queryOf(VideoQuery), async (c) => {
      const video = await devices.video(
        c.req.valid('param').id,
        c.req.valid('query').format,
        c.req.raw.signal,
      );

      return new Response(ownerStream(video.body, c.req.raw, hooks(c)), {
        headers: {
          'Content-Type': video.type,
          // A stream that's compressed or buffered on the way arrives in bursts.
          'Cache-Control': 'no-store, no-transform',
        },
      });
    })
    .get('/devices/:id/screenshot', paramOf(DeviceParam), async (c) => {
      const png = await devices.screenshot(c.req.valid('param').id);

      return new Response(png, {
        headers: {
          'Content-Type': 'image/png',
          'Content-Disposition': 'attachment; filename="device.png"',
        },
      });
    });

export type DevicesApp = ReturnType<typeof createDeviceRoutes>;
