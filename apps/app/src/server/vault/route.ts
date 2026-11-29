import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { parseVaultUpdate } from '~/server/vault/config';

import type { createVaultService } from './service';

export const createVaultRoutes = (vault: ReturnType<typeof createVaultService>) =>
  new Hono<ApiEnv>()
    .get('/vault', async (c) => c.json(await vault.settings()))
    .post('/vault', parsedBody(parseVaultUpdate), async (c) =>
      c.json(await vault.save(c.req.valid('json'))),
    );

export type VaultApp = ReturnType<typeof createVaultRoutes>;
