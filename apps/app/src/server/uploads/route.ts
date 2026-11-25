import { basename } from 'node:path';

import { MAX_UPLOAD_BODY_BYTES, UPLOAD_ID, UploadSchema } from '@visor/shared/uploads';
import { Hono } from 'hono';
import * as z from 'zod';

import { type ApiEnv, jsonBody, paramOf } from '@/lib/http/middleware.server';

import { UPLOAD_ERROR, type Uploads } from './uploads';

// Types a browser shows without running anything, like its PDF viewer or its player, which a
// sandbox would block.
const SHOWN = /^(?:application\/pdf|image\/(?:png|jpeg|gif|webp)|text\/plain|video\/|audio\/)/;

// Shown in the app's preview or its own tab. Anything else, like an uploaded page, is sandboxed so
// it can't run as the app.
const uploadedFile = (path: string) => {
  const file = Bun.file(path);

  return new Response(file, {
    headers: {
      'Content-Security-Policy': SHOWN.test(file.type)
        ? "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'"
        : "sandbox; default-src 'none'; frame-ancestors 'self'",
      'Content-Type': file.type || 'application/octet-stream',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(basename(path))}`,
      'Cache-Control': 'private, max-age=86400',
    },
  });
};

const upload = paramOf(z.object({ id: z.string().regex(UPLOAD_ID) }));

/** Files attached in the composer: saved before sending, opened from the chat, or taken off. */
export const createUploadRoutes = (uploads: Uploads) =>
  new Hono<ApiEnv>()
    .basePath('/uploads')
    .post(
      '/',
      jsonBody(UploadSchema, { message: UPLOAD_ERROR, limit: MAX_UPLOAD_BODY_BYTES }),
      async (c) => c.json(await uploads.save(c.req.valid('json'))),
    )
    .get('/terminal', async (c) => c.json(await uploads.terminalUsage()))
    .post('/terminal/clear', async (c) => {
      await uploads.clearTerminals();

      return c.json({ ok: true });
    })
    .post('/:id/remove', upload, async (c) => {
      await uploads.remove(c.req.valid('param').id);

      return c.json({ ok: true });
    })
    .get('/:id', upload, (c) => {
      const file = uploads.file(c.req.valid('param').id);

      return file ? uploadedFile(file) : c.json({ error: 'That file is gone.' }, 404);
    });

export type UploadsApp = ReturnType<typeof createUploadRoutes>;
