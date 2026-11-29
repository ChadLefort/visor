import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { createGithubImageRoutes, createGithubRoutes } from '~/server/github/route';
import { createJiraImageRoutes, createJiraRoutes } from '~/server/jira/route';

import type { Panels } from './panel-http';

export const createPanelRoutes = ({
  panels,
  linked = new Set(),
}: {
  panels: Panels;
  linked?: ReadonlySet<string>;
}) =>
  new Hono<ApiEnv>()
    .route('/', createGithubImageRoutes(panels))
    .route('/', createJiraImageRoutes(panels))
    .route(
      '/',
      createGithubRoutes(
        panels,
        () => {},
        async () => linked,
      ),
    )
    .route(
      '/',
      createJiraRoutes(panels, () => {}),
    );
