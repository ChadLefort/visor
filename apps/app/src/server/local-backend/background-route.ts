import {
  BackgroundInputSchema,
  type BackgroundStatus,
  KeepEnvironmentInputSchema,
} from '@visor/shared/background';
import { Hono } from 'hono';

import { readKeepEnvironment, writeKeepEnvironment } from '@/desktop/environment-setting';
import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';

import { forgetFromBackend } from './environment-copy';
import { environmentNotice } from './environment-notice';
import { createLoginAgent, daemonLaunch } from './login-agent';

// Whether this Mac's backend starts at login; only the Mac app's backend daemon offers it.
const loginAgent = createLoginAgent();

/** An app update can move the runtime and resources, so an enabled login agent follows them. */
export const refreshLoginAgent = () => loginAgent.refresh();

// The profile the Mac app's launcher reads the environment switch from, beside its window's look.
// Only the Mac app keeps a copy of the environment, so only its backend offers the switch.
const launcherProfile = (launch = daemonLaunch(), platform = process.platform) =>
  platform === 'darwin' ? launch?.root : undefined;

// With what a launch noticed about the login shell since this backend started, and the switch.
const withEnvironment = async (
  status: Omit<BackgroundStatus, 'environment' | 'keepEnvironment'>,
): Promise<BackgroundStatus> => {
  const environment = environmentNotice();
  const profile = launcherProfile();

  return {
    ...status,
    ...(environment ? { environment } : {}),
    ...(profile ? { keepEnvironment: await readKeepEnvironment(profile) } : {}),
  };
};

export const createBackgroundRoutes = () =>
  new Hono<ApiEnv>()
    .get('/background', async (c) => c.json(await withEnvironment(await loginAgent.status())))
    .post(
      '/background',
      jsonBody(BackgroundInputSchema, { message: 'Say whether to run in the background.' }),
      async (c) => {
        if (!(await loginAgent.status()).available)
          return c.json(
            { error: 'Only the desktop app’s backend can run in the background.' },
            404,
          );

        return c.json(
          await withEnvironment(await loginAgent.setEnabled(c.req.valid('json').enabled)),
        );
      },
    )
    .post(
      '/background/environment',
      jsonBody(KeepEnvironmentInputSchema, {
        message: 'Say whether to start with the last environment.',
      }),
      async (c) => {
        const profile = launcherProfile();

        if (!profile)
          return c.json({ error: 'Only the Mac app keeps a copy of the environment.' }, 404);

        const { keep } = c.req.valid('json');

        await writeKeepEnvironment(profile, keep);

        // Off forgets the copy at once, so the launcher never needs to open the Keychain again.
        if (!keep) await forgetFromBackend();

        return c.json(await withEnvironment(await loginAgent.status()));
      },
    );

export type BackgroundApp = ReturnType<typeof createBackgroundRoutes>;
