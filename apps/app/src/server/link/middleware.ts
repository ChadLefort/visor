import { createMiddleware } from 'hono/factory';

import type { PublicEnv } from '@/lib/http/middleware.server';
import type { createApplicationLink } from '@/server/link/application-link';

export const UNKNOWN_INSTANCE = { error: 'Unknown linked instance.' };

// A key in the headers is checked before the body is read, so a caller without one can't hold a
// request open by sending its body slowly. The route's method checks it again with the body.
export const linked = (app: Pick<ReturnType<typeof createApplicationLink>, 'fromLinkedInstance'>) =>
  createMiddleware<PublicEnv>(async (c, next) => {
    if (!app.fromLinkedInstance(c.req.raw.headers)) return c.json(UNKNOWN_INSTANCE, 401);

    await next();
  });
