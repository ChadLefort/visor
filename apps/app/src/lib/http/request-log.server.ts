import { getLogger } from '@logtape/logtape';
import type { Context, Next } from 'hono';
import { matchedRoutes } from 'hono/route';

const logger = getLogger(['visor', 'http']);
const CATCH_ALL = new Set(['*', '/*']);

// The route that answered, or the one the path was for when a catch-all like the sign-in check
// did. Templates only, like `/api/tickets/:key`: a path's own values can be tokens.
const routeTemplate = (c: Context) => {
  const routes = matchedRoutes(c);

  return (
    [routes[c.req.routeIndex], ...routes.toReversed()].find(
      (route) => route && !CATCH_ALL.has(route.path),
    )?.path ?? '(unmatched)'
  );
};

/** Logs each API request at debug level, by route template: paths, queries, headers and bodies can hold tokens. */
export const logRequest = async (c: Context, next: Next) => {
  const started = performance.now();

  await next();

  logger.debug('{method} {route} {status} {duration}ms', () => ({
    method: c.req.method,
    route: routeTemplate(c),
    status: c.res.status,
    duration: Math.round(performance.now() - started),
  }));
};
