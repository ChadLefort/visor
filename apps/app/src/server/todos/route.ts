import { TODO_ID } from '@visor/shared/todos/todo-list';
import {
  TodoDoneQuerySchema,
  TodoLookupQuerySchema,
  TodoMoveSchema,
  TodoRevisionSchema,
  TodoStartInputSchema,
} from '@visor/shared/todos/todo-requests';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import {
  jsonBody,
  noQuery,
  paramOf,
  parsedBody,
  queryOf,
  requestContext,
  stillSignedIn,
} from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';

import type { TodoActions } from './actions';
import { OWNER_REQUIRED, parseTodo, parseTodoEdit } from './documents';
import type { TodoStartActions } from './start';

const notFound = () => json(404, { error: 'Todo endpoint not found.' });
const todo = paramOf(z.object({ id: z.string().check(z.regex(TODO_ID)) }), notFound);
const signedIn = stillSignedIn(OWNER_REQUIRED);
const revision = jsonBody(TodoRevisionSchema, { message: 'Provide the current todo revision.' });

const createTodoStartRoutes = (app: TodoStartActions) =>
  new Hono<ApiEnv>()
    .post(
      '/:id/start',
      todo,
      jsonBody(TodoStartInputSchema, {
        message: 'This page is older than Visor. Reload Visor, then press Start again.',
      }),
      signedIn,
      async (c) =>
        c.json(
          await app.startTodo(
            c.req.valid('param').id,
            c.req.valid('json'),
            c.var,
            requestContext(c),
          ),
        ),
    )
    .get('/progress', signedIn, async (c) =>
      c.json(await app.todosProgress(c.var.session.owner, requestContext(c))),
    )
    .get('/progress/linked', signedIn, async (c) =>
      c.json(await app.linkedProgress(c.var.session.owner, requestContext(c))),
    )
    .get('/:id/runs-in', todo, signedIn, async (c) =>
      c.json(await app.todoRunsIn(c.req.valid('param').id, c.var.session.owner, requestContext(c))),
    )
    .get('/:id/progress', todo, signedIn, async (c) =>
      c.json(
        await app.todoProgress(c.req.valid('param').id, c.var.session.owner, requestContext(c)),
      ),
    );

export const createTodoRoutes = (app: TodoActions & TodoStartActions) =>
  new Hono<ApiEnv>()
    .basePath('/todos')
    .get('/done', queryOf(TodoDoneQuerySchema), signedIn, async (c) =>
      c.json(await app.listDoneTodos(c.req.valid('query'), c.var.session.owner, requestContext(c))),
    )
    .get('/lookup', queryOf(TodoLookupQuerySchema), signedIn, async (c) =>
      c.json(await app.findTodos(c.req.valid('query').ids, c.var.session.owner, requestContext(c))),
    )
    .use(noQuery('Todo actions take no query parameters.'))
    .get('/', signedIn, async (c) =>
      c.json(await app.listTodos(c.var.session.owner, requestContext(c))),
    )
    .post('/', parsedBody(parseTodo), signedIn, async (c) =>
      c.json(
        await app.createTodo(c.req.valid('json'), c.var.session.owner, requestContext(c), true),
        201,
      ),
    )
    .post('/:id/edit', todo, parsedBody(parseTodoEdit), signedIn, async (c) =>
      c.json(
        await app.editTodo(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.session.owner,
          requestContext(c),
        ),
      ),
    )
    .post('/:id/delete', todo, revision, signedIn, async (c) =>
      c.json(
        await app.deleteTodo(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.session.owner,
          requestContext(c),
        ),
      ),
    )
    .post('/:id/complete', todo, revision, signedIn, async (c) =>
      c.json(
        await app.completeTodo(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.session.owner,
          requestContext(c),
        ),
      ),
    )
    .post('/:id/reopen', todo, revision, signedIn, async (c) =>
      c.json(
        await app.reopenTodo(
          c.req.valid('param').id,
          c.req.valid('json'),
          c.var.session.owner,
          requestContext(c),
        ),
      ),
    )
    .post(
      '/:id/move',
      todo,
      jsonBody(TodoMoveSchema, { message: 'Name the todo to move before, or null for the end.' }),
      signedIn,
      async (c) =>
        c.json(
          await app.moveTodo(
            c.req.valid('param').id,
            c.req.valid('json'),
            c.var.session.owner,
            requestContext(c),
          ),
        ),
    )
    .route('/', createTodoStartRoutes(app))
    .all('*', notFound);

export type TodosApp = ReturnType<typeof createTodoRoutes>;
