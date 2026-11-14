import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '@/lib/http/middleware.server';
import type { FeatureContext } from '@/server/runtime/feature-context';

import { parseAppearanceInput, saveAppearance } from './appearance';

export const createAppearanceRoutes = (store: FeatureContext) =>
  new Hono<ApiEnv>().post('/appearance', parsedBody(parseAppearanceInput), async (c) =>
    c.json(await saveAppearance(store, c.req.valid('json'))),
  );

export type AppearanceApp = ReturnType<typeof createAppearanceRoutes>;
