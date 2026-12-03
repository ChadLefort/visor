import { WorktreesQuerySchema } from '@visor/shared/projects/repositories';
import { Hono } from 'hono';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import type { FindTicket } from '~/server/jira/tickets';

import { repositoryProviders, requireProject } from './repositories';
import type { RepositoryProvider } from './repositories';
import { listWorktrees } from './worktrees';

export const createRepositoryRoutes = (
  projects: () => Promise<string[]>,
  providerOf: RepositoryProvider,
  findTicket?: FindTicket,
) =>
  new Hono<ApiEnv>()
    // Asks visor about each project, so only Settings reads it.
    .get('/repositories/providers', async (c) =>
      c.json(await repositoryProviders(await projects(), providerOf)),
    )
    .get('/repositories/worktrees', queryOf(WorktreesQuerySchema), async (c) =>
      c.json(
        await listWorktrees(
          requireProject(await projects(), c.req.valid('query').path),
          findTicket && ((branch) => findTicket(branch)),
        ),
      ),
    );

export type RepositoriesApp = ReturnType<typeof createRepositoryRoutes>;
