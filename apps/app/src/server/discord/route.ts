import { DiscordUpdateSchema } from '@visor/shared/integrations/discord';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createDiscordService } from './service';

export const createDiscordRoutes = (discord: ReturnType<typeof createDiscordService>) =>
  new Hono<ApiEnv>()
    .get('/discord', (c) => c.json(discord.settings()))
    .post(
      '/discord',
      jsonBody(DiscordUpdateSchema, {
        message:
          'Provide a bot token from the Discord developer portal and an optional channel ID, which is 17 to 20 digits.',
      }),
      async (c) => c.json(await discord.save(c.req.valid('json'))),
    );

export type DiscordApp = ReturnType<typeof createDiscordRoutes>;
