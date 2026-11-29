import { Hono } from 'hono';
import { etag } from 'hono/etag';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { assertSafeBinding } from '~/server/auth/service';
import type { ProfileAuthentication } from '~/server/auth/service';

import { parseSettingsUpdate } from './repository';
import type { createSettingsFeature } from './runtime';

type SettingsOptions = {
  actions: ReturnType<typeof createSettingsFeature>;
  auth: ProfileAuthentication;
};

const settingsBody = parsedBody((input) => input);

export const createSettingsRoutes = ({ actions, auth }: SettingsOptions) =>
  new Hono<ApiEnv>()
    // Read again each time the dashboard's stream opens, so the page's tag answers 304 when nothing
    // changed and it keeps the snapshot it already checked.
    .get('/settings', etag({ weak: true }), async (c) => c.json(await actions.snapshot()))
    .get('/settings/file', async (c) => c.json(await actions.file()))
    .put('/settings', settingsBody, async (c) => {
      const update = parseSettingsUpdate(c.req.valid('json'));

      assertSafeBinding(update.settings, await auth.metadata(c.req.raw.headers));

      return c.json(await actions.update(update));
    });
