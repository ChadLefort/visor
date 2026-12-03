import { FolderPathSchema, FolderQuerySchema } from '@visor/shared/projects/folders';
import { Hono } from 'hono';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { checkOwnerFolder, folderLabel, suggestFolders } from './owner-folders';
import type { FolderRules } from './owner-folders';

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
