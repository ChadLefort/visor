import { ProjectPathSchema } from '@visor/shared/projects/projects';
import { RepositoryDirectoryQuerySchema } from '@visor/shared/projects/repositories';
import { Hono } from 'hono';

import { parsedBody, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import {
  parseEditProject,
  parseMoveProject,
  parseProjectPath,
  parseProjectPaths,
  parseProjectSetup,
} from '~/server/chats/projects';

import type { createProjectActionsView } from './project-runtime';

export const createProjectRoutes = (app: ReturnType<typeof createProjectActionsView>) =>
  new Hono<ApiEnv>()
    .get('/projects/icon', async (c) => {
      const directory = c.req.query('project');

      const icon =
        directory && directory.length <= 4096 ? await app.projectIcon(directory) : undefined;

      if (!icon) return new Response(null, { status: 404 });

      return new Response(icon.bytes, {
        headers: {
          'Content-Type': icon.type,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      });
    })
    .post('/projects', parsedBody(parseProjectPaths), async (c) =>
      c.json(await app.addProjects(c.req.valid('json'))),
    )
    .get('/projects/repositories', queryOf(RepositoryDirectoryQuerySchema), async (c) =>
      c.json(await app.findRepositories(c.req.valid('query'))),
    )
    .post('/projects/edit', parsedBody(parseEditProject), async (c) =>
      c.json(await app.editProject(c.req.valid('json'))),
    )
    .get('/projects/files', queryOf(ProjectPathSchema), async (c) =>
      c.json(await app.readProjectFiles(c.req.valid('query'))),
    )
    .post('/projects/setup', parsedBody(parseProjectSetup), async (c) =>
      c.json(await app.setUpProject(c.req.valid('json'))),
    )
    .post('/projects/move', parsedBody(parseMoveProject), async (c) =>
      c.json(await app.moveProject(c.req.valid('json'))),
    )
    .get('/projects/chats', queryOf(ProjectPathSchema), async (c) =>
      c.json(await app.countProjectChats(c.req.valid('query'))),
    )
    .post('/projects/remove', parsedBody(parseProjectPath), async (c) =>
      c.json(await app.removeProject(c.req.valid('json'))),
    );
