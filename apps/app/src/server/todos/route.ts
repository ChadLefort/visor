import { TODO_ID } from '@visor/shared/todo-list';
import {
  TodoDoneQuerySchema,
  TodoLookupQuerySchema,
  type TodoRevision,
} from '@visor/shared/todo-requests';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import {
  type ApiEnv,
  noQuery,
  paramOf,
  parsedBody,
  queryOf,
  requestContext,
  stillSignedIn,
} from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';

import type { TodoActions } from './actions';
import {
  parseTodo,
  parseTodoEdit,
  parseTodoMove,
  parseTodoRevision,
  parseTodoStart,
} from './documents';
import type { TodoStartActions } from './start';

const notFound = () => json(404, { error: 'Todo endpoint not found.' });
const todo = paramOf(z.object({ id: z.string().check(z.regex(TODO_ID)) }), notFound);
// Checked before the action, not after: a change that already happened isn't reported as refused.
const signedIn = stillSignedIn('Sign in to manage todos.');
const revision = parsedBody<TodoRevision>(parseTodoRevision);

/** Start, the one action that starts agent work, and how the work it made stands. */
const createTodoStartRoutes = (app: TodoStartActions) =>
  new Hono<ApiEnv>()
    // Answers the todo and the conversation its work is in, new or already going, and the linked
    // instance it's on when it isn't this one.
    .post('/:id/start', todo, parsedBody(parseTodoStart), signedIn, async (c) =>
      c.json(
        await app.startTodo(c.req.valid('param').id, c.req.valid('json'), c.var, requestContext(c)),
      ),
    )
    // Every open todo's here, by its id, at once.
    .get('/progress', signedIn, async (c) =>
      c.json(await app.todosProgress(c.var.session.owner, requestContext(c))),
    )
    // The todos whose work may be on another linked instance, as those instances answer.
    .get('/progress/linked', signedIn, async (c) =>
      c.json(await app.linkedProgress(c.var.session.owner, requestContext(c))),
    )
    .get('/:id/progress', todo, signedIn, async (c) =>
      c.json(
        await app.todoProgress(c.req.valid('param').id, c.var.session.owner, requestContext(c)),
      ),
    );

/**
 * The owner's todos: the open ones listed, completed ones a page at a time, any by id, and each
 * made, edited, completed, reordered and started. Only Start starts agent work.
 */
export const createTodoRoutes = (app: TodoActions & TodoStartActions) =>
  new Hono<ApiEnv>()
    .basePath('/todos')
    // The two reads that take a query come before the rule that every other takes none.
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
    .post('/:id/move', todo, parsedBody(parseTodoMove), signedIn, async (c) =>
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
