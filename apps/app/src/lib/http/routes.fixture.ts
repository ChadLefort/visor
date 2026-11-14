import { Hono } from 'hono';

import { type ApiEnv, apiHeaders, failure } from './middleware.server';

/** A feature's routes alone, mounted at `path` as the API mounts them, with its headers and errors. */
export const mountRoutes = (path: string, routes: Hono<ApiEnv>) =>
  new Hono<ApiEnv>().onError(failure).use(apiHeaders).route(path, routes);
