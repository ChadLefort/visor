import type { Context } from '@earendil-works/chord/context';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import type { LinkedPlanning } from '@visor/shared/todos/planning';
import { Hono } from 'hono';
import * as z from 'zod';

import { noQuery, paramOf, requestContext, stillSignedIn } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { OwnerPrincipal } from '~/server/auth/principal';

const key = paramOf(z.object({ key: z.string().max(300).refine(isTaskKey) }), () =>
  json(404, { error: 'Conversation not found.' }),
);

export const createPlanningRoutes = (app: {
  readPlanning: (key: string, owner: OwnerPrincipal, context: Context) => Promise<LinkedPlanning>;
}) =>
  new Hono<ApiEnv>()
    .basePath('/planning')
    .use(noQuery('Linked context takes no query parameters.'))
    .get('/:key', key, stillSignedIn('Sign in to read linked context.'), async (c) =>
      c.json(
        await app.readPlanning(c.req.valid('param').key, c.var.session.owner, requestContext(c)),
      ),
    );

export type PlanningApp = ReturnType<typeof createPlanningRoutes>;
