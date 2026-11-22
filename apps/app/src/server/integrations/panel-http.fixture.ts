import { Hono } from 'hono';

import type { ApiEnv } from '@/lib/http/middleware.server';
import { createGithubImageRoutes, createGithubRoutes } from '@/server/github/route';
import { createJiraImageRoutes, createJiraRoutes } from '@/server/jira/route';

import type { Panels } from './panel-http';

/**
 * The GitHub and Jira views. Both take the owner's comments; GitHub also reviews and re-runs jobs,
 * Jira assigns and moves.
 */
export const createPanelRoutes = ({ panels }: { panels: Panels }) =>
  new Hono<ApiEnv>()
    .route('/', createGithubImageRoutes(panels))
    .route('/', createJiraImageRoutes(panels))
    .route(
      '/',
      createGithubRoutes(panels, () => {}),
    )
    .route(
      '/',
      createJiraRoutes(panels, () => {}),
    );
