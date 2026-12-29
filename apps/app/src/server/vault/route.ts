import { VaultUpdateSchema } from '@visor/shared/integrations/vault';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { createVaultService } from './service';

export const createVaultRoutes = (vault: ReturnType<typeof createVaultService>) =>
  new Hono<ApiEnv>()
    .get('/vault', async (c) => c.json(await vault.settings()))
    .post(
      '/vault',
      jsonBody(VaultUpdateSchema, {
        message:
          "Provide the Vaultwarden address and the agent account's API key and master password.",
      }),
      async (c) => c.json(await vault.save(c.req.valid('json'))),
    );

export type VaultApp = ReturnType<typeof createVaultRoutes>;
