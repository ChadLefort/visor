import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { parseDiscordUpdate } from './config';
import type { createDiscordService } from './service';

export const createDiscordRoutes = (discord: ReturnType<typeof createDiscordService>) =>
  new Hono<ApiEnv>()
    .get('/discord', (c) => c.json(discord.settings()))
    .post('/discord', parsedBody(parseDiscordUpdate), async (c) =>
      c.json(await discord.save(c.req.valid('json'))),
    );

export type DiscordApp = ReturnType<typeof createDiscordRoutes>;
