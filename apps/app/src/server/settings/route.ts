import { Hono } from 'hono';

import { type ApiEnv, parsedBody } from '@/lib/http/middleware.server';
import { assertPasswordForBinding, type ProfileAuthentication } from '@/server/auth/service';

import { parseSettingsUpdate } from './repository';
import type { createSettingsFeature } from './runtime';

type SettingsOptions = {
  actions: ReturnType<typeof createSettingsFeature>;
  auth: ProfileAuthentication;
};

const settingsBody = parsedBody((input) => input);

export const createSettingsRoutes = ({ actions, auth }: SettingsOptions) =>
  new Hono<ApiEnv>()
    .get('/settings', async (c) => c.json(await actions.snapshot()))
    .get('/settings/file', async (c) => c.json(await actions.file()))
    .put('/settings', settingsBody, async (c) => {
      const update = parseSettingsUpdate(c.req.valid('json'));

      assertPasswordForBinding(update.settings, await auth.metadata(c.req.raw.headers));

      return c.json(await actions.update(update));
    });
