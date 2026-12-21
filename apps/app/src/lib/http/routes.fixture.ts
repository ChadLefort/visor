import { Hono } from 'hono';

import { apiHeaders, failure, jsonVersions } from './middleware.server';
import type { ApiEnv } from './middleware.server';

export const mountRoutes = (path: string, routes: Hono<ApiEnv>) =>
  new Hono<ApiEnv>().onError(failure).use(apiHeaders, jsonVersions).route(path, routes);
