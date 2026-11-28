import { RecordingSchema, SpokenSchema } from '@visor/shared/speech';
import { UPLOAD_ID } from '@visor/shared/uploads';
import { Hono } from 'hono';
import * as z from 'zod';

import { type ApiEnv, jsonBody, paramOf, parsedBody } from '~/lib/http/middleware.server';
import { audioFile } from '~/lib/http/response.server';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { createSpeechActions } from '~/server/speech/actions';
import { saveListen } from '~/server/speech/listen';

import { parseVoiceChoice, saveVoice } from './chosen-voice';
import { parseListen } from './listen';

/** A recording sent as base64 for Whisper: up to 8 MB of audio. */
const RECORDING_BODY_BYTES = 12 * 1024 * 1024;

const clip = paramOf(z.object({ id: z.string().regex(UPLOAD_ID) }));

/** Listen, the chosen voice, dictation and reading aloud, and the voice clips a reply plays. */
export const createSpeechRoutes = (
  app: ReturnType<typeof createSpeechActions>,
  store: FeatureContext,
) =>
  new Hono<ApiEnv>()
    .basePath('/speech')
    .get('/', async (c) => c.json(await app.status()))
    .post('/listen', parsedBody(parseListen), async (c) =>
      c.json({ enabled: await saveListen(store, c.req.valid('json')) }),
    )
    .post('/voice', parsedBody(parseVoiceChoice), async (c) =>
      c.json({ voice: await saveVoice(store, c.req.valid('json')) }),
    )
    .post(
      '/transcribe',
      jsonBody(RecordingSchema, {
        message: 'Send a recording up to 8 MB.',
        limit: RECORDING_BODY_BYTES,
      }),
      async (c) => c.json(await app.transcribe(c.req.valid('json'))),
    )
    .post(
      '/speak',
      jsonBody(SpokenSchema, { message: 'Send some text to read aloud.' }),
      async (c) => c.json(await app.speak(c.req.valid('json'))),
    )
    .get('/clips/:id', clip, async (c) => c.json(await app.clip(c.req.valid('param').id)))
    .get('/clips/:id/audio', clip, async (c) => {
      await app.clip(c.req.valid('param').id);

      const file = app.clipAudio(c.req.valid('param').id);

      return file ? audioFile(file) : c.json({ error: 'That voice clip is gone.' }, 404);
    });

export type SpeechApp = ReturnType<typeof createSpeechRoutes>;
