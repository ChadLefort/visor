import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { SettingsRepository } from '~/server/settings/repository';

import { parseAppearanceInput } from './appearance';

export const createAppearanceRoutes = (store: SettingsRepository['appearance']) =>
  new Hono<ApiEnv>().post('/appearance', parsedBody(parseAppearanceInput), async (c) => {
    const appearance = c.req.valid('json');

    return c.json(await store.update(() => appearance));
  });

export type AppearanceApp = ReturnType<typeof createAppearanceRoutes>;
