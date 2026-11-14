import { MAX_IMAGE_BODY_BYTES } from '@visor/shared/images/attachments';
import { LOCAL_TASK_ID, StartLocalTaskSchema } from '@visor/shared/tasks/local-tasks';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import * as z from 'zod';

import {
  type ApiEnv,
  jsonBody,
  noQuery,
  paramOf,
  parsedBody,
  requestContext,
  stillSignedIn,
} from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';

import { parseBoardMove } from './board';
import { parseLocalRevision, parseLocalTask, parseLocalTaskEdit } from './documents';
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

const taskBody = <T extends object>(parse: (input: Record<string, unknown>) => T) =>
  parsedBody(parse, MAX_IMAGE_BODY_BYTES);

/** Kanban tasks the owner makes, edits, starts or deletes, and cards moved between lanes. */
export const createLocalTaskRoutes = (app: LocalTasks) =>
  new Hono<ApiEnv>()
    .basePath('/local-tasks')
    .use(noQuery('Local task actions take no query parameters.'))
    .post('/', taskBody(parseLocalTask), ready, signedIn, async (c) =>
      c.json(
        await app.createLocalTask(c.req.valid('json'), c.var.session.owner, requestContext(c)),
        201,
      ),
    )
    .post('/board/move', taskBody(parseBoardMove), ready, signedIn, async (c) =>
      c.json(await app.moveBoardCard(c.req.valid('json'), requestContext(c))),
    )
    .post('/:id/edit', task, taskBody(parseLocalTaskEdit), ready, signedIn, async (c) =>
      c.json(
        await app.editLocalTask(c.req.valid('param').id, c.req.valid('json'), requestContext(c)),
      ),
    )
    .post('/:id/start', task, jsonBody(StartLocalTaskSchema), ready, signedIn, async (c) =>
      c.json(
        await app.startLocalTask(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.session.owner,
          requestContext(c),
        ),
      ),
    )
    .post('/:id/delete', task, taskBody(parseLocalRevision), ready, signedIn, async (c) =>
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
