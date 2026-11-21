import { NeedsQuerySchema } from '@visor/shared/needs-you-rows';
import { Hono, type MiddlewareHandler } from 'hono';

import { type ApiEnv, queryOf } from '@/lib/http/middleware.server';

import type { NeedsService } from './service';

/** Needs you, as the sidebar lists it, for the web app and the iPhone app alike. */
export const createNeedsRoutes = (needs: NeedsService) =>
  new Hono<ApiEnv>().get('/needs', queryOf(NeedsQuerySchema), async (c) =>
    c.json(await needs.read(c.req.valid('query').timeZone)),
  );

/**
 * Wraps GitHub's or Jira's routes so a write through Visor, like a merge or a status move, shows in
 * Needs you on the next read. It forgets before the response goes, which is what the web waits on.
 */
export const forgetAfterWrites =
  (needs: Pick<NeedsService, 'forget'>, source: 'pulls' | 'issues'): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    try {
      await next();
    } finally {
      if (c.req.method === 'POST') needs.forget(source);
    }
  };

export type NeedsApp = ReturnType<typeof createNeedsRoutes>;
