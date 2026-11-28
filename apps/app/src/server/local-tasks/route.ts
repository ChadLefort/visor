import { LOCAL_TASK_ID } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import * as z from 'zod';

import {
  type ApiEnv,
  noQuery,
  paramOf,
  parsedBody,
  requestContext,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import { parseLocalRevision } from './documents';
import type { localTaskActions } from './runtime';

type LocalTasks = ReturnType<typeof localTaskActions>;

const notFound = () => json(404, { error: 'Local task endpoint not found.' });
const task = paramOf(z.object({ id: z.string().regex(LOCAL_TASK_ID) }), notFound);

const ready = createMiddleware<ApiEnv>(async (c, next) => {
  c.req.raw.signal.throwIfAborted();
  await next();
});

// Checked before the action, not after: a change that already happened isn't reported as refused.
const signedIn = stillSignedIn('Sign in to manage tasks.');

/** Deleting a local task and its conversation, from the conversation's own menu. */
export const createLocalTaskRoutes = (app: LocalTasks) =>
  new Hono<ApiEnv>()
    .basePath('/local-tasks')
    .use(noQuery('Local task actions take no query parameters.'))
    .post('/:id/delete', task, parsedBody(parseLocalRevision), ready, signedIn, async (c) =>
      c.json(
        await app.deleteLocalTask(c.req.valid('param').id, c.req.valid('json'), requestContext(c)),
      ),
    )
    .all('*', (c) =>
      c.req.method === 'POST'
        ? notFound()
        : c.json({ error: 'Use POST for local task actions.' }, 405),
    );

export type LocalTasksApp = ReturnType<typeof createLocalTaskRoutes>;
