import { FolderPathSchema, FolderQuerySchema } from '@visor/shared/folders';
import { Hono } from 'hono';

import { type ApiEnv, queryOf } from '~/lib/http/middleware.server';

import { checkOwnerFolder, folderLabel, type FolderRules, suggestFolders } from './owner-folders';

/** The owner's own folder choices for a chat: suggestions as they type, and a check of the pick. */
export const createFolderRoutes = (rules: () => FolderRules) =>
  new Hono<ApiEnv>()
    .get('/folders', queryOf(FolderQuerySchema), async (c) =>
      c.json(await suggestFolders(c.req.valid('query').q, rules())),
    )
    .get('/folders/check', queryOf(FolderPathSchema), async (c) => {
      const path = await checkOwnerFolder(c.req.valid('query').path, rules());

      return c.json({ path, label: await folderLabel(path, rules()) });
    });

export type FoldersApp = ReturnType<typeof createFolderRoutes>;
