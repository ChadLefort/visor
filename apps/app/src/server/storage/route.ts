import { StorageRemovalRequestSchema, StorageRemovalSchema } from '@visor/shared/profile/storage';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { StorageService } from './service';

const RemovalParam = z.object({ part: StorageRemovalSchema });

export const createStorageRoutes = (storage: StorageService) =>
  new Hono<ApiEnv>()
    .get('/storage', async (c) => c.json(await storage.view()))
    .post(
      '/storage/:part/remove',
      paramOf(RemovalParam),
      jsonBody(StorageRemovalRequestSchema, { message: 'Say which chats to remove this from.' }),
      async (c) =>
        c.json(await storage.remove(c.req.valid('param').part, c.req.valid('json').keys)),
    );

export type StorageApp = ReturnType<typeof createStorageRoutes>;
