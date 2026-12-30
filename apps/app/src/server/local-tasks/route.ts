import { LOCAL_TASK_ID, LocalTaskRevisionSchema } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import * as z from 'zod';

import {
  jsonBody,
  noQuery,
  paramOf,
  requestContext,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import type { LocalTaskActions } from './actions';

const task = paramOf(z.object({ id: z.string().regex(LOCAL_TASK_ID) }));

const signedIn = stillSignedIn('Sign in to manage tasks.');

export const createLocalTaskRoutes = (app: LocalTaskActions) =>
  new Hono<ApiEnv>()
    .basePath('/local-tasks')
    .use(noQuery('Local task actions take no query parameters.'))
    .post(
      '/:id/delete',
      task,
      jsonBody(LocalTaskRevisionSchema, { message: 'Provide the current task revision.' }),
      signedIn,
      async (c) => {
        c.req.raw.signal.throwIfAborted();

        return c.json(
          await app.deleteLocalTask(
            c.req.valid('param').id,
            c.req.valid('json'),
            requestContext(c),
          ),
        );
      },
    );

export type LocalTasksApp = ReturnType<typeof createLocalTaskRoutes>;
