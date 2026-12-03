import { DirectoryPathSchema, DirectoryQuerySchema } from '@visor/shared/projects/directories';
import { Hono } from 'hono';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { checkOwnerDirectory, directoryLabel, suggestDirectories } from './owner-directories';
import type { DirectoryRules } from './owner-directories';

export const createDirectoryRoutes = (rules: () => DirectoryRules) =>
  new Hono<ApiEnv>()
    .get('/folders', queryOf(DirectoryQuerySchema), async (c) =>
      c.json(await suggestDirectories(c.req.valid('query').q, rules())),
    )
    .get('/folders/check', queryOf(DirectoryPathSchema), async (c) => {
      const path = await checkOwnerDirectory(c.req.valid('query').path, rules());

      return c.json({ path, label: await directoryLabel(path, rules()) });
    });

export type DirectoriesApp = ReturnType<typeof createDirectoryRoutes>;
