import { UPLOAD_ID } from '@visor/shared/composer/uploads';
import { DictationChoiceSchema } from '@visor/shared/speech/dictation';
import {
  ListenInputSchema,
  RecordingSchema,
  SpokenSchema,
  VoiceChoiceSchema,
} from '@visor/shared/speech/speech';
import { Hono } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { audioFile } from '~/lib/http/response.server';
import type { FeatureContext } from '~/server/runtime/feature-context';
import {
  MAX_RECORDING_BYTES,
  NOTHING_TO_SPEAK,
  RECORDING_TOO_LARGE,
} from '~/server/speech/actions';
import type { createSpeechActions } from '~/server/speech/actions';
import { saveListen } from '~/server/speech/listen';

import { saveDictation } from './chosen-dictation';
import { saveVoice } from './chosen-voice';

// oxlint-disable-next-line visor/comments -- base64 size overhead
/** Base64 grows a recording by a third, and the rest is room for the JSON around it. */
const RECORDING_BODY_BYTES = MAX_RECORDING_BYTES * 1.5;

const clip = paramOf(z.object({ id: z.string().regex(UPLOAD_ID) }));

const dictationChoice = jsonBody(DictationChoiceSchema, {
  message: 'Pick one of the dictation models.',
});

export const createSpeechRoutes = (
  app: ReturnType<typeof createSpeechActions>,
  store: FeatureContext,
) =>
  new Hono<ApiEnv>()
    .basePath('/speech')
    .get('/', async (c) => c.json(await app.status()))
    .post(
      '/listen',
      jsonBody(ListenInputSchema, { message: 'Say whether Listen is on.' }),
      async (c) => c.json({ enabled: await saveListen(store, c.req.valid('json')) }),
    )
    .post(
      '/voice',
      jsonBody(VoiceChoiceSchema, { message: 'Pick one of Visor’s voices.' }),
      async (c) => c.json({ voice: await saveVoice(store, c.req.valid('json')) }),
    )
    .post(
      '/dictate',
      jsonBody(RecordingSchema, {
        message: RECORDING_TOO_LARGE,
        limit: RECORDING_BODY_BYTES,
      }),
      async (c) => c.json(await app.dictate(c.req.valid('json'))),
    )
    .post('/dictation', dictationChoice, async (c) =>
      c.json({ model: await saveDictation(store, c.req.valid('json')) }),
    )
    .post('/dictation/install', dictationChoice, async (c) => {
      app.installDictation(c.req.valid('json').model);

      return c.json(await app.status());
    })
    .post('/speak', jsonBody(SpokenSchema, { message: NOTHING_TO_SPEAK }), async (c) =>
      c.json(await app.speak(c.req.valid('json'))),
    )
    .get('/clips/:id', clip, async (c) => c.json(await app.clip(c.req.valid('param').id)))
    .get('/clips/:id/audio', clip, async (c) => {
      await app.clip(c.req.valid('param').id);

      const file = app.clipAudio(c.req.valid('param').id);

      return file ? audioFile(file) : c.json({ error: 'That voice clip is gone.' }, 404);
    });

export type SpeechApp = ReturnType<typeof createSpeechRoutes>;
