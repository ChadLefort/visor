import { NeedsQuerySchema } from '@visor/shared/needs-you-rows';
import { Hono } from 'hono';

import { type ApiEnv, queryOf } from '@/lib/http/middleware.server';

import type { NeedsService } from './service';

/** Needs you, as the sidebar lists it, for the web app and the iPhone app alike. */
export const createNeedsRoutes = (needs: NeedsService) =>
  new Hono<ApiEnv>().get('/needs', queryOf(NeedsQuerySchema), async (c) =>
    c.json(await needs.read(c.req.valid('query').timeZone)),
  );

export type NeedsApp = ReturnType<typeof createNeedsRoutes>;
