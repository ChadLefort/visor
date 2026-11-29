import { Hono } from 'hono';

import { type ApiEnv, apiHeaders, failure } from './middleware.server';

export const mountRoutes = (path: string, routes: Hono<ApiEnv>) =>
  new Hono<ApiEnv>().onError(failure).use(apiHeaders).route(path, routes);
