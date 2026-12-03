import { ArchivedQuerySchema, ExistQuerySchema } from '@visor/shared/chats/archive';
import type { ArchivedPage, ArchivedQuery } from '@visor/shared/chats/archive';
import { Hono } from 'hono';

import { parsedBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { existingKeys } from '~/server/dashboard/board';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { autoArchive, parseArchive, parseAutoArchive, setArchived } from './archive';

export const createArchiveRoutes = (
  store: FeatureContext,
  archived: (query: ArchivedQuery) => Promise<ArchivedPage>,
) =>
  new Hono<ApiEnv>()
    .get('/conversations/exist', queryOf(ExistQuerySchema), async (c) =>
      c.json({
        keys: await existingKeys(store.harness(), store.root(), c.req.valid('query').keys),
      }),
    )
    .get('/conversations/archived', queryOf(ArchivedQuerySchema), async (c) =>
      c.json(await archived(c.req.valid('query'))),
    )
    .post('/conversations/archive', parsedBody(parseArchive), async (c) =>
      c.json(await setArchived(store, c.req.valid('json'))),
    )
    .post('/conversations/auto-archive', parsedBody(parseAutoArchive), async (c) =>
      c.json(await autoArchive(store, c.req.valid('json'))),
    );

export type ArchiveApp = ReturnType<typeof createArchiveRoutes>;
