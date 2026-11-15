import { BackgroundInputSchema, type BackgroundStatus } from '@visor/shared/background';
import { Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';
import { environmentChangedSinceStart } from '@/server/runtime/launch-timing';

import { createLoginAgent } from './login-agent';

// Whether this Mac's backend starts at login; only the Mac app's backend daemon offers it.
const loginAgent = createLoginAgent();

/** An app update can move the runtime and resources, so an enabled login agent follows them. */
export const refreshLoginAgent = () => loginAgent.refresh();

// With how the login shell changed since this backend started, when a launch noticed.
const withEnvironment = (status: Omit<BackgroundStatus, 'environment'>): BackgroundStatus => {
  const environment = environmentChangedSinceStart();

  return { ...status, ...(environment ? { environment } : {}) };
};

export const createBackgroundRoutes = () =>
  new Hono<ApiEnv>()
    .get('/background', async (c) => c.json(withEnvironment(await loginAgent.status())))
    .post(
      '/background',
      jsonBody(BackgroundInputSchema, { message: 'Say whether to run in the background.' }),
      async (c) => {
        if (!(await loginAgent.status()).available)
          return c.json(
            { error: 'Only the desktop app’s backend can run in the background.' },
            404,
          );

        return c.json(withEnvironment(await loginAgent.setEnabled(c.req.valid('json').enabled)));
      },
    );

export type BackgroundApp = ReturnType<typeof createBackgroundRoutes>;
