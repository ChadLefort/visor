import type { BotOverview } from '@visor/shared/bot/overview';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';

export const createBotRoutes = (overview: () => Promise<BotOverview>) =>
  new Hono<ApiEnv>().get('/bot', async (c) => c.json(await overview()));

export type BotApp = ReturnType<typeof createBotRoutes>;
