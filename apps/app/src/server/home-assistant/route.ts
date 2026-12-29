import {
  HOME_ASSISTANT_VOICE_PATH,
  HomeAssistantUpdateSchema,
} from '@visor/shared/integrations/home-assistant';
import { Hono } from 'hono';

import type { ApiEnv, PublicEnv } from '~/lib/http/middleware.server';
import { jsonBody } from '~/lib/http/middleware.server';
import { readBody } from '~/lib/http/response.server';

import type { openHomeAssistant } from './runtime';

export const createHomeAssistantRoutes = (homeAssistant: ReturnType<typeof openHomeAssistant>) =>
  new Hono<ApiEnv>()
    .get('/home-assistant', async (c) => c.json(await homeAssistant.settings()))
    .get('/home-assistant/weather', async (c) => c.json({ weather: await homeAssistant.weather() }))
    .get('/home-assistant/forecast', async (c) =>
      c.json({ forecast: await homeAssistant.forecast() }),
    )
    .post(
      '/home-assistant',
      jsonBody(HomeAssistantUpdateSchema, {
        message:
          'Provide the Home Assistant address and a long-lived access token from your Home Assistant profile.',
      }),
      async (c) => c.json(await homeAssistant.save(c.req.valid('json'))),
    )
    .post('/home-assistant/voice-key', async (c) => c.json(await homeAssistant.createVoiceSetup()))
    .post('/home-assistant/voice-key/remove', async (c) =>
      c.json(await homeAssistant.removeVoiceKey()),
    )
    .post('/voice/ask', async (c) => {
      const answer = await homeAssistant.ask(await readBody(c.req.raw));

      return answer ? c.json(answer) : c.json({ error: 'Send what was said as `text`.' }, 400);
    });

export type HomeAssistantApp = ReturnType<typeof createHomeAssistantRoutes>;

export const createVoiceRoutes = (app: ReturnType<typeof openHomeAssistant>) =>
  new Hono<PublicEnv>().post(HOME_ASSISTANT_VOICE_PATH, async (c) => {
    // A wrong key is refused before the body is read, so a stranger can't hold the request open.
    const answer = await app.voiceFor(c.req.header('authorization') ?? null);

    if (!answer) return c.json({ error: 'Unknown voice key.' }, 401);

    return c.json(await answer(await readBody(c.req.raw)));
  });
