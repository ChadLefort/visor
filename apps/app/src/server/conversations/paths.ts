import { isTaskKey } from '@visor/shared/tasks/local-tasks';
import { defineMiddleware } from 'hono/handler';

export const TICKET = '/tickets/:key';

// A conversation's key, like PROJ-123 or a task's or chat's id; anything else isn't one.
export const knownKey = defineMiddleware(async (c, next) => {
  if (!isTaskKey(c.req.param('key') ?? '')) return c.notFound();

  await next();
});
