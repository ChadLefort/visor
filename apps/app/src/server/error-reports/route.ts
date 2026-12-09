import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createErrorReports } from './runtime';

export const createErrorReportsRoutes = (reports: ReturnType<typeof createErrorReports>) =>
  new Hono<ApiEnv>().get('/error-reports', async (c) => c.json(await reports.status()));

export type ErrorReportsApp = ReturnType<typeof createErrorReportsRoutes>;
